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
  registerEditorKind,
  registerToolWindow,
  toolWindowService,
} from "@/workbench/contributions";
import { draftCount, keepDraft, useComments, type DraftReply } from "./comments";
import { errorText, goTo, usePlace, watchFactory, type GameSource, type View } from "./source";
import {
  GAME_KIND,
  runAgentTool,
  runGame,
  setPaused,
  showGame,
  stepOnce,
  stopGame,
  useGame,
  watchChanges,
} from "./store";

const PINS_WINDOW = "game-comments";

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
  await goTo(arg.task ?? null, arg.view ?? null, arg.source);
  if (arg.running !== undefined) useGame.setState({ game: arg.running, phase: "running", pictures: true });
  useComments.setState({ pinning: arg.pinning ?? false });
  if (arg.replies) useComments.setState({ replies: arg.replies });
  if (arg.pinning) toolWindowService().show(PINS_WINDOW, false);
  await showGame(false);
}

function togglePinning(): void {
  const { pinning } = useComments.getState();
  if (pinning) keepDraft();
  useComments.setState({ pinning: !pinning });
  if (!pinning) toolWindowService().show(PINS_WINDOW, false);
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
      onClose: () => void stopGame().catch(() => {}),
    }),
    registerToolWindow({
      id: PINS_WINDOW,
      title: "Game Comments",
      icon: "pin",
      anchor: "right",
      order: 61,
      stripe: "onUse",
      sessionContent: true,
      component: lazyComponent(() => import("./PinsWindow").then((m) => m.PinsWindow)),
      useBadge: () => useComments(draftCount) || null,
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
        id: "game.focus",
        title: "Show Game",
        category: "Game",
        hidden: true,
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
