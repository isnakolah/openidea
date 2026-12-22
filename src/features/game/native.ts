/** The desktop commands of the live game view (`src-tauri/src/commands/game.rs`). */
import { Channel } from "@tauri-apps/api/core";
import { callDesktop } from "@/platform/ipc";
import type { GameInput } from "./model";

export type GameEvent = { type: "output"; text: string; error: boolean } | { type: "exited"; message: string };

/** The placeholder's place in the page, in CSS pixels, and the page's zoom. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

export const gameNative = {
  /** Compiles the game's C#; false when it has none. */
  build: () => callDesktop<boolean>("game_build", {}),
  start: (width: number, height: number, onEvent: (e: GameEvent) => void) =>
    callDesktop<number>("game_start", {
      width: Math.round(width),
      height: Math.round(height),
      events: new Channel<GameEvent>(onEvent),
    }),
  stop: (game: number) => callDesktop<void>("game_stop", { game }),
  setFrame: (game: number, frame: Frame, visible: boolean) =>
    callDesktop<void>("game_set_frame", { game, frame, visible }),
  input: (game: number, input: GameInput) => callDesktop<void>("game_input", { game, input }),
  focus: (game: number, focused: boolean) => callDesktop<void>("game_focus", { game, focused }),
  screenshot: (game: number) => callDesktop<string>("game_screenshot", { game }),
};
