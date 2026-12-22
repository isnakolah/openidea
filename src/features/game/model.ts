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

/** Who asked for a run: the user's Run button, or Claude's `game_run`. */
export type RunBy = "user" | "agent";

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
 * worked running, `stop` ends it.
 */
export function whenBuildFails(_by: RunBy): "keep" | "stop" {
  // TODO(human): decide per who started the run ("user" or "agent"). Until then the game keeps running.
  return "keep";
}
