/** The window's one game: its phase, output, picture and time, and the runs that replace it. */
import { create } from "zustand";
import { isTauri, onIdeEvent } from "@/platform/ipc";
import type { GameCandidate } from "@/platform/ipc";
import { isMacHost } from "@/platform/keymap";
import { isRemoteWindow } from "@/platform/remote";
import { maybeEditorService, type EditorInput } from "@/workbench/contributions";
import {
  isGameFile,
  keyInput,
  outputText,
  stepsOf,
  whenBuildFails,
  withLine,
  type GameInput,
  type Kept,
  type OutputLine,
  type Phase,
  type RunBy,
  type Step,
} from "./model";
import { gameNative, type GameEvent } from "./native";
import { ask, errorText } from "./source";

export const GAME_KIND = "game";
export const gameInputOf = (): EditorInput => ({
  kind: GAME_KIND,
  key: "main",
});

/** A version of a task that has not landed, played by the person. */
export interface Trial {
  task: number;
  letter: string;
  commit: string;
}

interface GameStore {
  phase: Phase;
  /** Why the last run failed or the game ended. */
  message: string | null;
  /** The running game; it stays while a new version compiles and starts. */
  game: number | null;
  /** What runs, ran last or failed is this candidate, not the project's own game. */
  trial: Trial | null;
  /** The game runs out of sight and is shown as pictures: over SSH, on Windows and Linux. */
  pictures: boolean;
  /** The last of those pictures. */
  picture: string | null;
  output: OutputLine[];
  /** Claude is running or playing the game. */
  claude: boolean;
  /** The keyboard goes to the game as soon as it shows. */
  takeFocus: boolean;
  /** The game stands still, everything in it. */
  paused: boolean;
  speed: number;
  /** A newer version failed: what runs is the last one that worked. */
  stale: boolean;
  /** What this version took over from the one before; `null` once read. */
  kept: Kept | null;
  /** Saved changes run by themselves while the game does. */
  auto: boolean;
}

export const useGame = create<GameStore>(() => ({
  phase: "idle",
  message: null,
  game: null,
  trial: null,
  pictures: false,
  picture: null,
  output: [],
  claude: false,
  takeFocus: false,
  paused: false,
  speed: 1,
  stale: false,
  kept: null,
  auto: true,
}));

/** Whether this window can show a game's own picture; elsewhere it gets pictures of it. */
export const showsLive = () => isTauri() && !isRemoteWindow() && isMacHost();

/** The placeholder's size in device pixels, so the game's first frame already fits. */
let size: () => { width: number; height: number } = () => ({
  width: 1280,
  height: 720,
});
export const setSizeSource = (source: typeof size) => {
  size = source;
};

const end = (game: number, pictures = useGame.getState().pictures) =>
  pictures ? gameNative.close(game) : gameNative.stop(game);

const GONE = { game: null, picture: null, paused: false, speed: 1, stale: false, kept: null } as const;

export async function showGame(focus: boolean): Promise<void> {
  await maybeEditorService()?.openInput(gameInputOf(), { focus });
  if (focus) useGame.setState({ takeFocus: true });
}

export async function stopGame(): Promise<void> {
  const { game, pictures } = useGame.getState();
  current = null;
  useGame.setState({ ...GONE, trial: null, phase: "idle", message: null });
  if (game !== null) await end(game, pictures);
}

/** The latest run: one that was stopped or replaced meanwhile leaves the state alone. */
let current: object | null = null;
let running: Promise<void> | null = null;

const stopped = () => new Error("The game was stopped before it ran.");

/** A run failed: the last version goes on, or the tab stops at the error. */
async function failed(by: RunBy, e: unknown): Promise<void> {
  const { game, pictures } = useGame.getState();
  if (game !== null && whenBuildFails(by) === "keep") {
    useGame.setState({ phase: "running", message: errorText(e), stale: true });
    return;
  }
  useGame.setState({ ...GONE, phase: "failed", message: errorText(e) });
  if (game !== null) await end(game, pictures).catch(() => {});
}

function onGameEvent(e: GameEvent, run: object): void {
  if (current !== run) return;
  if (e.type === "output") {
    useGame.setState((s) => ({ output: withLine(s.output, { text: e.text, error: e.error }) }));
    return;
  }
  const { game, pictures } = useGame.getState();
  useGame.setState({ ...GONE, phase: "exited", message: e.message });
  if (game !== null) void end(game, pictures).catch(() => {});
}

async function buildAndStart(by: RunBy): Promise<void> {
  const run = {};
  current = run;
  if (by !== "change") {
    await showGame(by === "user");
    // The game reads its files from disk.
    await maybeEditorService()?.saveAll({ skipUntitled: true });
  }
  useGame.setState({ phase: "building", message: null });
  try {
    const { trial } = useGame.getState();
    const candidate = trial && { task: trial.task, letter: trial.letter };
    await gameNative.prepare(candidate);
    if (current !== run) throw stopped();
    useGame.setState({ phase: "starting" });
    const from = useGame.getState().game;
    const { width, height } = size();
    if (showsLive()) await startLive(run, width, height, from, candidate);
    else {
      const opened = await gameNative.open(width, height, from, candidate);
      if (current !== run) {
        await gameNative.close(opened.game);
        throw stopped();
      }
      const message = opened.pictures ? null : "This machine has no display, so the game runs without a picture.";
      useGame.setState({
        ...GONE,
        phase: "running",
        game: opened.game,
        pictures: true,
        kept: opened.kept,
        message,
        output: [],
      });
    }
  } catch (e) {
    if (current === run) await failed(by, e);
    throw e;
  }
}

async function startLive(
  run: object,
  width: number,
  height: number,
  from: number | null,
  candidate: GameCandidate | null,
): Promise<void> {
  // Lines of the new version, shown once it is the one on screen.
  const early: GameEvent[] = [];
  let shown = false;
  const started = await gameNative.start(width, height, from, candidate, (e) =>
    shown ? onGameEvent(e, run) : early.push(e),
  );
  if (current !== run) {
    await gameNative.stop(started.game);
    throw stopped();
  }
  useGame.setState({
    ...GONE,
    phase: "running",
    game: started.game,
    pictures: false,
    kept: started.kept,
    message: null,
    output: [],
  });
  shown = true;
  early.forEach((e) => onGameEvent(e, run));
  // The old version showed until now, so the picture never went blank.
  if (from !== null) void gameNative.stop(from).catch(() => {});
}

/** Compiles the game and runs it, in place of the one running. A run already under way is joined. */
export function runGame(by: RunBy): Promise<void> {
  running ??= buildAndStart(by).finally(() => {
    running = null;
  });
  return running;
}

/**
 * Plays a candidate of a task, or with `null` the project's own game, in place of what runs: the
 * tab has one game, and one version's state never goes on in the other.
 */
export async function playVersion(trial: Trial | null): Promise<void> {
  await stopGame();
  await running?.catch(() => {});
  useGame.setState({ trial });
  await runGame("user");
}

/** Runs saved changes of the game's files, once they settle. */
export function watchChanges(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { game, auto, trial } = useGame.getState();
      // A candidate stays as it was handed over.
      if (game === null || !auto || trial) return;
      // What changed during a run needs one of its own.
      if (running) settle();
      else runGame("change").catch(() => {});
    }, SETTLE_MS);
  };
  const off = onIdeEvent("fsChanged", (e) => {
    if (useGame.getState().game === null) return;
    if ([...e.created, ...e.modified, ...e.removed].some(isGameFile)) settle();
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}
/** An agent writes several files one after another. */
const SETTLE_MS = 800;

/** Input of the person; positions are in points of the stage, `box` is its size. */
export function sendInput(game: number, input: GameInput, box: { width: number; height: number }): Promise<unknown> {
  if (!useGame.getState().pictures) return gameNative.input(game, input);
  const part = input.type === "key" ? input : { ...input, x: input.x / box.width, y: input.y / box.height };
  return ask(
    game,
    "input",
    part.type === "mouseMove" ? { ...part, dx: part.dx / box.width, dy: part.dy / box.height } : { ...part },
  );
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function runningGame(): number {
  const { game } = useGame.getState();
  if (game === null) throw new Error("The game isn't running: start it with game_run.");
  return game;
}

export async function setPaused(on: boolean): Promise<void> {
  await ask(runningGame(), "pause", { on });
  useGame.setState({ paused: on });
}

/** One physics tick; a running game stands still first. */
export async function stepOnce(): Promise<void> {
  const game = runningGame();
  if (!useGame.getState().paused) await setPaused(true);
  await ask(game, "step", { ticks: 1 });
}

export async function setSpeed(speed: number): Promise<void> {
  await ask(runningGame(), "time", { speed });
  useGame.setState({ speed });
}

/** Puts the game's state back to a tick of the last minute; it stands still there. */
export async function rewind(tick: number): Promise<void> {
  const { value } = await ask(runningGame(), "rewind", { tick });
  useGame.setState({ paused: true, kept: value as Kept });
}

/** The current frame, as base64 PNG. */
export async function shot(game: number): Promise<string> {
  if (!useGame.getState().pictures) return gameNative.screenshot(game);
  const { picture } = await ask(game, "shot");
  if (!picture) throw new Error("The game sent no picture.");
  return picture;
}

async function press(value: unknown): Promise<string> {
  const steps = stepsOf(value);
  const game = runningGame();
  const box = { width: 1, height: 1 };
  const hold = (step: Step, pressed: boolean) =>
    Promise.all(step.keys.map((key) => sendInput(game, keyInput(key, pressed), box)));
  for (const step of steps) {
    // oxlint-disable no-await-in-loop -- the steps are played one after another
    try {
      await hold(step, true);
      await wait(step.ms);
    } finally {
      await hold(step, false).catch(() => {});
    }
    // oxlint-enable no-await-in-loop
  }
  return "Done. Look at the result with game_screenshot.";
}

/** What `game_run` answers about the state the new version took over. */
function keptText(kept: Kept | null): string {
  if (!kept) return "The game is running in the Game tab.";
  const lost = [...kept.missing, ...kept.lost];
  return [
    `The new version is running in the Game tab and goes on where the last one was (${kept.restored} nodes).`,
    ...(lost.length ? [`Started again: ${lost.join(", ")}.`] : []),
    "Tweens, sounds and random numbers always start again.",
  ].join(" ");
}

/** One of Claude's game tools; answers text, or JSON with the picture. */
export async function runAgentTool(tool: string, args: Record<string, unknown>): Promise<unknown> {
  const { trial } = useGame.getState();
  if (trial)
    throw new Error(
      `The person is playing candidate ${trial.letter} of #${trial.task} in the Game tab. Leave it to them and try again when it is closed.`,
    );
  useGame.setState({ claude: true });
  try {
    switch (tool) {
      case "game_run":
        await runGame("agent");
        return keptText(useGame.getState().kept);
      case "game_stop":
        await stopGame();
        return "Stopped.";
      case "game_press":
        return await press(args.steps);
      case "game_screenshot":
        return {
          summary: "The game's current frame",
          $image: { data: await shot(runningGame()), mimeType: "image/png" },
        };
      case "game_output": {
        const { phase, message, output } = useGame.getState();
        return outputText(phase, message, output, typeof args.limit === "number" ? args.limit : 50);
      }
      default:
        throw new Error(`Unknown game tool ${tool}`);
    }
  } finally {
    useGame.setState({ claude: false });
  }
}
