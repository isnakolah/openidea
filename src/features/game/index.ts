/**
 * The game view: the project's Godot game compiled and running in an editor tab, live on macOS
 * and as pictures elsewhere, with Claude's tools to run it, play it, look at it and read its
 * output. At a factory task's place it shows the game as that task has it.
 */
import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { Badge, lazyComponent } from "@/ui";
import {
  notifications,
  notifyTabTitlesChanged,
  registerAgentSide,
  registerEditorKind,
  showAgentSide,
} from "@/workbench/contributions";
import { draftCount, keepDraft, useComments, type DraftReply } from "./comments";
import { errorText, goTo, usePlace, watchFactory, type GameSource, type View } from "./source";
import {
  GAME_KIND,
  runAgentTool,
  playVersion,
  runGame,
  setPaused,
  showGame,
  stepOnce,
  stopGame,
  useGame,
  watchChanges,
} from "./store";

/** The comments beside the game, in place of the conversation. */
const PINS_SIDE = "game-comments";

/** `game.place`: `{ task, view?, source? }`; `source` answers for the host (the design's samples). */
interface PlaceArg {
  task?: number | null;
  view?: View;
  source?: GameSource;
  /** A game of `source` that runs in the tab already. */
  running?: number;
  pinning?: boolean;
  /** Answers to comments that were not sent yet. */
  replies?: readonly DraftReply[];
}

const say = (title: string) => (e: unknown) => notifications().notify({ level: "warning", title, body: errorText(e) });

async function place(arg: PlaceArg): Promise<void> {
  // The project's own game: a version somebody tried from a task makes room for it.
  if (!arg.source && (arg.task ?? null) === null && useGame.getState().trial) await stopGame();
  await goTo(arg.task ?? null, arg.view ?? null, arg.source);
  if (arg.running !== undefined) useGame.setState({ game: arg.running, phase: "running", pictures: true });
  useComments.setState({ pinning: arg.pinning ?? false });
  if (arg.replies) useComments.setState({ replies: arg.replies });
  if (arg.pinning) showAgentSide(PINS_SIDE);
  await showGame(false);
}

async function playCandidate({ task, letter }: { task: number; letter: string }): Promise<void> {
  await goTo(task, "play");
  const candidate = usePlace.getState().detail?.candidates.find((c) => c.letter === letter);
  if (!candidate) return;
  // The tab says why a run failed.
  await playVersion({ task, letter, commit: candidate.commit }).catch(() => {});
}

function togglePinning(): void {
  const { pinning } = useComments.getState();
  if (pinning) keepDraft();
  useComments.setState({ pinning: !pinning });
  if (!pinning) showAgentSide(PINS_SIDE);
}

export function activate() {
  const disposers = [
    registerEditorKind({
      kind: GAME_KIND,
      component: lazyComponent(() => import("./GameEditor").then((m) => m.GameEditor)),
      title: () => tx("Game"),
      icon: () => "file-godot",
      trailing: () =>
        useGame.getState().claude
          ? createElement(Badge, {
              dot: true,
              tone: "claude",
              tooltip: true,
              children: tx("Claude is using the game"),
            })
          : null,
      keepAlive: true,
      singleton: true,
      keepsState: true,
      onClose: () => void stopGame().catch(() => {}),
    }),
    registerAgentSide({
      id: PINS_SIDE,
      title: "Comments",
      covers: (input) => input.kind === GAME_KIND,
      component: lazyComponent(() => import("./PinsWindow").then((m) => m.PinsWindow)),
      useCount: () => useComments(draftCount),
    }),
    registerActions([
      {
        id: "game.run",
        title: "Run Game",
        category: "Game",
        description: "Compile the project's Godot game and run it live in the Game tab",
        icon: "run",
        keywords: ["godot", "play", "restart"],
        when: "projectOpen",
        // The tab says why a run failed.
        run: () => runGame("user").catch(() => {}),
      },
      {
        id: "game.stop",
        title: "Stop Game",
        category: "Game",
        description: "Stop the game running in the Game tab",
        icon: "stop",
        when: "projectOpen",
        run: () => stopGame(),
      },
      {
        id: "game.pause",
        title: "Pause Game",
        category: "Game",
        description: "Make the game stand still, or go on",
        icon: "pause",
        when: "projectOpen",
        toggled: () => useGame.getState().paused,
        run: () => setPaused(!useGame.getState().paused).catch(say(tx("The game did not pause"))),
      },
      {
        id: "game.step",
        title: "Step Game",
        category: "Game",
        description: "Play one physics tick of the game, then stand still",
        icon: "step-over",
        when: "projectOpen",
        run: () => stepOnce().catch(say(tx("The game did not step"))),
      },
      {
        id: "game.pin",
        title: "Pin a Comment on the Game",
        category: "Game",
        description: "Click the picture to say what should change there; the game stands still meanwhile",
        icon: "comment-pin",
        when: "projectOpen",
        toggled: () => useComments.getState().pinning,
        run: togglePinning,
      },
      {
        // A factory task's place: `{ task, view? }`.
        id: "game.place",
        title: "Show the Game of a Task",
        category: "Game",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => place((arg ?? {}) as PlaceArg),
      },
      {
        // A candidate of a factory task, before it lands: `{ task, letter }`.
        id: "game.playCandidate",
        title: "Play What Was Built",
        category: "Game",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => playCandidate(arg as { task: number; letter: string }),
      },
      {
        id: "game.focus",
        title: "Show Game",
        category: "Game",
        when: "projectOpen",
        run: () => showGame(true),
      },
      {
        // Claude's game tools (`McpUiRequest::Game`): `{ tool, args, onResult }`.
        id: "game.mcpTool",
        title: "Run Game Tool",
        category: "Game",
        hidden: true,
        run: async ({ arg }) => {
          const a = arg as {
            tool: string;
            args: Record<string, unknown>;
            onResult: (value: unknown) => void;
          };
          a.onResult(await runAgentTool(a.tool, a.args ?? {}));
        },
      },
    ]),
    watchChanges(),
    watchFactory(),
    // Drafts belong to the task they were pinned on.
    usePlace.subscribe(
      (s, prev) => s.task !== prev.task && useComments.setState({ drafts: [], replies: [], selected: null }),
    ),
    useGame.subscribe((s, prev) => s.claude !== prev.claude && notifyTabTitlesChanged()),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
