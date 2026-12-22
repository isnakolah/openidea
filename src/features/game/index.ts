/**
 * The live game view: the project's Godot game compiled and running in an editor tab, with
 * Claude's tools to run it, play it, look at it and read its output. macOS only.
 */
import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { Badge, lazyComponent } from "@/ui";
import { notifyTabTitlesChanged, registerEditorKind } from "@/workbench/contributions";
import { GAME_KIND, runAgentTool, runGame, showGame, stopGame, useGame } from "./store";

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
    useGame.subscribe((s, prev) => s.claude !== prev.claude && notifyTabTitlesChanged()),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
