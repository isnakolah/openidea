/** The live game view's plain logic: input events, Claude's key steps, the output buffer. */

export interface Modifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

export type GameInput =
  | {
      type: "key";
      code: string;
      text: string;
      pressed: boolean;
      repeat: boolean;
      modifiers: Modifiers;
    }
  | {
      type: "mouseButton";
      x: number;
      y: number;
      button: number;
      buttons: number;
      pressed: boolean;
      double: boolean;
      modifiers: Modifiers;
    }
  | {
      type: "mouseMove";
      x: number;
      y: number;
      dx: number;
      dy: number;
      buttons: number;
      modifiers: Modifiers;
    };

export interface OutputLine {
  /** Its place in the whole output, dropped lines included. */
  seq: number;
  text: string;
  error: boolean;
}

/** `idle`: never ran or was stopped. `failed`: the build or the start failed. `exited`: it ended by itself. */
export type Phase = "idle" | "building" | "starting" | "running" | "failed" | "exited";

/** Who asked for a run: the user's Run button, Claude's `game_run`, or a saved change to the game's files. */
export type RunBy = "user" | "agent" | "change";

const NO_MODIFIERS: Modifiers = {
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
};
const OUTPUT_LINES = 1000;

export function modifiersOf(e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): Modifiers {
  return { shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey };
}

/** Godot's number for a web mouse button (left, middle, right are 0, 1, 2 there). */
export const mouseButton = (button: number): number | null => ({ 0: 1, 1: 3, 2: 2 })[button] ?? null;

export function keyInput(code: string, pressed: boolean): GameInput {
  return {
    type: "key",
    code,
    text: "",
    pressed,
    repeat: false,
    modifiers: NO_MODIFIERS,
  };
}

export interface Step {
  keys: string[];
  ms: number;
}

const MAX_STEP_MS = 10_000;
const MAX_STEPS = 20;

/** The steps of a `game_press` call; throws what Claude should correct. */
export function stepsOf(value: unknown): Step[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STEPS)
    throw new Error(`"steps" is a list of 1 to ${MAX_STEPS} steps like {"keys": ["KeyW"], "ms": 500}`);
  return value.map((raw: unknown, i) => {
    const step = (raw ?? {}) as { keys?: unknown; ms?: unknown };
    const { keys, ms } = step;
    if (!Array.isArray(keys) || !keys.every((k): k is string => typeof k === "string"))
      throw new Error(`Step ${i + 1}: "keys" is a list of key names like "KeyW" or "Space"`);
    if (typeof ms !== "number" || !(ms > 0) || ms > MAX_STEP_MS)
      throw new Error(`Step ${i + 1}: "ms" is a time from 1 to ${MAX_STEP_MS}`);
    return { keys, ms };
  });
}

/** `lines` with the new one, the oldest dropped past the limit. */
export function withLine(lines: OutputLine[], line: Omit<OutputLine, "seq">): OutputLine[] {
  const seq = (lines.at(-1)?.seq ?? 0) + 1;
  return [...lines.slice(Math.max(0, lines.length + 1 - OUTPUT_LINES)), { ...line, seq }];
}

/** What `game_output` answers. */
export function outputText(phase: Phase, message: string | null, lines: OutputLine[], limit: number): string {
  const state = {
    idle: "The game isn't running.",
    building: "The game is being compiled.",
    starting: "The game is starting.",
    running: "The game is running.",
    failed: "The game didn't start.",
    exited: "The game ended.",
  }[phase];
  const shown = lines.slice(-Math.max(1, limit));
  return [
    message ? `${state} ${message}` : state,
    shown.length ? shown.map((l) => (l.error ? `ERROR ${l.text}` : l.text)).join("\n") : "No output.",
  ].join("\n");
}

/**
 * What happens to the game on screen when a new build fails: `keep` leaves the last version that
 * worked running, marked as old, `stop` ends it. A person who ran their own change wants its
 * error, not yesterday's game; an agent's half-done work must not take the game away from whoever
 * is playing it.
 */
export function whenBuildFails(by: RunBy): "keep" | "stop" {
  return by === "user" ? "stop" : "keep";
}

/** Files Godot imports before a game can load them: the same as `ASSETS` in `crates/ide-game/src/build.rs`. */
export const ASSETS =
  "png jpg jpeg svg webp bmp tga exr hdr wav ogg mp3 glb gltf fbx obj dae blend ttf otf woff woff2 csv po".split(" ");
const SOURCES = "cs csproj gd tscn scn tres res gdshader gdshaderinc".split(" ");
const GAME_FILE = new RegExp(`\\.(${[...SOURCES, ...ASSETS].join("|")})$|[\\\\/]project\\.godot$`, "i");

/** Files a running game is made of; Godot's and .NET's own output is not. */
export const isGameFile = (path: string): boolean =>
  !/[\\/](\.godot|\.mono|bin|obj|\.git)[\\/]/.test(path) && GAME_FILE.test(path);

/** What a new version took over from the one before, or a game that went back in time. */
export interface Kept {
  /** Nodes that go on as play had left them. */
  restored: number;
  missing: string[];
  lost: string[];
  /** What both play and the new version changed: the new version's counts. */
  replaced?: string[];
  /** What the new version changed and play had taken away. */
  unseen?: string[];
}

/** What `game_run` answers about the state the new version took over. */
export function keptText(kept: Kept | null): string {
  if (!kept) return "The game is running in the Game tab.";
  const { restored, missing, lost, replaced = [], unseen = [] } = kept;
  return [
    `The new version is running in the Game tab and goes on where the last one was: what play had changed in ${restored} nodes came along, everything else is as in the files.`,
    ...(replaced.length ? [`Play and the edit both changed these, and the edit counts: ${replaced.join(", ")}.`] : []),
    ...(unseen.length
      ? [
          `These were changed, but play had taken them away, so they are not there: ${unseen.join(", ")}. Use game_stop and then game_run to see them.`,
        ]
      : []),
    ...(missing.length ? [`Not in this version, or not made again: ${missing.join(", ")}.`] : []),
    ...(lost.length ? [`Started again: ${lost.join(", ")}.`] : []),
    "Tweens, sounds and random numbers always start again.",
  ].join(" ");
}

/** "0:12" for a place in a clip or in the last minute. */
export function timeOf(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The rates offered beside normal speed. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
