/** The window's one game: its phase, output and view, and the runs that replace it. */
import { create } from "zustand";
import { maybeEditorService, type EditorInput } from "@/workbench/contributions";
import {
  keyInput,
  outputText,
  stepsOf,
  whenBuildFails,
  withLine,
  type OutputLine,
  type Phase,
  type RunBy,
  type Step,
} from "./model";
import { gameNative } from "./native";

export const GAME_KIND = "game";
export const gameInputOf = (): EditorInput => ({
  kind: GAME_KIND,
  key: "main",
});

interface GameStore {
  phase: Phase;
  /** Why the last run failed or the game ended. */
  message: string | null;
  /** The running game's view; it stays while a new version compiles. */
  game: number | null;
  output: OutputLine[];
  /** Claude is running or playing the game. */
  claude: boolean;
  /** The keyboard goes to the game as soon as it shows. */
  takeFocus: boolean;
}

export const useGame = create<GameStore>(() => ({
  phase: "idle",
  message: null,
  game: null,
  output: [],
  claude: false,
  takeFocus: false,
}));

/** The placeholder's size in device pixels, so the game's first frame already fits. */
let size: () => { width: number; height: number } = () => ({
  width: 1280,
  height: 720,
});
export const setSizeSource = (source: typeof size) => {
  size = source;
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function showGame(focus: boolean): Promise<void> {
  await maybeEditorService()?.openInput(gameInputOf(), { focus });
  if (focus) useGame.setState({ takeFocus: true });
}

export async function stopGame(): Promise<void> {
  const { game } = useGame.getState();
  current = null;
  useGame.setState({ game: null, phase: "idle", message: null });
  if (game !== null) await gameNative.stop(game);
}

/** The latest run: one that was stopped or replaced meanwhile leaves the state alone. */
let current: object | null = null;
let running: Promise<void> | null = null;

const stopped = () => new Error("The game was stopped before it ran.");

async function buildAndStart(by: RunBy): Promise<void> {
  const run = {};
  current = run;
  await showGame(by === "user");
  // The game reads its files from disk.
  await maybeEditorService()?.saveAll({ skipUntitled: true });
  useGame.setState({ phase: "building", message: null });
  try {
    await gameNative.build();
  } catch (e) {
    if (current !== run) throw stopped();
    const { game } = useGame.getState();
    if (game !== null && whenBuildFails(by) === "keep") useGame.setState({ phase: "running", message: errorText(e) });
    else {
      useGame.setState({ phase: "failed", message: errorText(e), game: null });
      if (game !== null) await gameNative.stop(game);
    }
    throw e;
  }
  if (current !== run) throw stopped();
  useGame.setState({ phase: "starting", output: [], game: null });
  try {
    const { width, height } = size();
    let ended = false;
    const game = await gameNative.start(width, height, (e) => {
      if (current !== run) return;
      if (e.type === "output") {
        useGame.setState((s) => ({
          output: withLine(s.output, { text: e.text, error: e.error }),
        }));
        return;
      }
      ended = true;
      const { game: view } = useGame.getState();
      useGame.setState({ phase: "exited", message: e.message, game: null });
      if (view !== null) void gameNative.stop(view).catch(() => {});
    });
    if (current !== run) {
      await gameNative.stop(game);
      throw stopped();
    }
    if (ended) void gameNative.stop(game).catch(() => {});
    else useGame.setState({ phase: "running", game });
  } catch (e) {
    if (current !== run) throw e;
    useGame.setState({ phase: "failed", message: errorText(e), game: null });
    throw e;
  }
}

/** Compiles the game and runs it, in place of the one running. A run already under way is joined. */
export function runGame(by: RunBy): Promise<void> {
  running ??= buildAndStart(by).finally(() => {
    running = null;
  });
  return running;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function runningGame(): number {
  const { game } = useGame.getState();
  if (game === null) throw new Error("The game isn't running: start it with game_run.");
  return game;
}

async function press(value: unknown): Promise<string> {
  const steps = stepsOf(value);
  const game = runningGame();
  const hold = (step: Step, pressed: boolean) =>
    Promise.all(step.keys.map((key) => gameNative.input(game, keyInput(key, pressed))));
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

/** One of Claude's game tools; answers text, or JSON with the picture. */
export async function runAgentTool(tool: string, args: Record<string, unknown>): Promise<unknown> {
  useGame.setState({ claude: true });
  try {
    switch (tool) {
      case "game_run":
        await runGame("agent");
        return "The game is running in the Game tab.";
      case "game_stop":
        await stopGame();
        return "Stopped.";
      case "game_press":
        return await press(args.steps);
      case "game_screenshot":
        return {
          summary: "The game's current frame",
          $image: {
            data: await gameNative.screenshot(runningGame()),
            mimeType: "image/png",
          },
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
