/**
 * The game's commands. The desktop shows it live (`src-tauri/src/commands/game.rs`, macOS only);
 * its host compiles it and answers anything about it (`ide-host/src/mcp/game.rs`), over SSH too.
 */
import { Channel } from "@tauri-apps/api/core";
import { call, callDesktop, commands } from "@/platform/ipc";
import type { GameCandidate } from "@/platform/ipc";
import type { GameInput, Kept } from "./model";

export type GameEvent = { type: "output"; text: string; error: boolean } | { type: "exited"; message: string };

/** The placeholder's place in the page, in CSS pixels, and the page's zoom. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

export interface GameAnswer {
  value: unknown;
  /** Base64. */
  picture: string | null;
}

export const gameNative = {
  /** Compiles and imports the game, or a candidate's in a copy of its own; false when it has no C#. */
  prepare: (candidate: GameCandidate | null) => call(commands.gamePrepare(candidate)),
  start: (
    width: number,
    height: number,
    from: number | null,
    candidate: GameCandidate | null,
    onEvent: (e: GameEvent) => void,
  ) =>
    callDesktop<{ game: number; kept: Kept | null }>("game_start", {
      width: Math.round(width),
      height: Math.round(height),
      from,
      candidate,
      events: new Channel<GameEvent>(onEvent),
    }),
  /** Runs it out of sight, to be shown as pictures. */
  open: (width: number, height: number, from: number | null, candidate: GameCandidate | null) =>
    call(commands.gameOpen(Math.round(width), Math.round(height), from, candidate)),
  stop: (game: number) => callDesktop<void>("game_stop", { game }),
  close: async (game: number) => void (await call(commands.gameClose(game))),
  /** Every running game of the project, the agents' too. */
  list: () => call(commands.gameList()),
  ask: (game: number, method: string, args: Record<string, unknown> = {}): Promise<GameAnswer> =>
    call(commands.gameAsk(game, method, args)),
  setFrame: (game: number, frame: Frame, visible: boolean) =>
    callDesktop<void>("game_set_frame", { game, frame, visible }),
  input: (game: number, input: GameInput) => callDesktop<void>("game_input", { game, input }),
  focus: (game: number, focused: boolean) => callDesktop<void>("game_focus", { game, focused }),
  screenshot: (game: number) => callDesktop<string>("game_screenshot", { game }),
  /**
   * Keeps the picture a comment is pinned on: the current one, or the recorder's of an earlier
   * tick. Its digest, or `null` without a factory.
   */
  still: (game: number, tick: number | null) => call(commands.gameStill(game, tick)),
};
