/**
 * The names of things that move. A page says what a thing is, not how it moves; `MotionGroup` compares where every
 * named thing was with where it is.
 *
 * Inside a named thing three more attributes help where the engine would have to guess:
 * `data-mo-words` marks the words that travel out of a box, `data-mo-read` the text of an answer that is drawn line
 * by line, `data-mo-late` what comes in after it.
 */
export type MotionKind = "row" | "say" | "fold" | "pop" | "dialog" | "panel" | "page" | "fade" | "card";

export interface MotionOptions {
  /** How it goes; without it, the way that belongs to its kind. `none`: gone at once. */
  out?: MotionKind | "none";
  /** The name of what it comes from: a message comes from the box it was written in. */
  from?: string;
  /** The name of what it goes to when it leaves. */
  to?: string;
  /** Stays tinted for a moment after it arrived. */
  trace?: boolean;
  /** The list it is in. In another one afterwards, it travels there. Things inside inherit it. */
  list?: string;
  /** A box whose height follows what is in it. */
  size?: boolean;
  /** What it says. A number counts, a sign without words is drawn, other words change over. */
  value?: string | number;
}

/** Attributes that name a thing: `<li {...mo("card:52", "card", { trace: true })}>`. The name stays with the thing. */
export function mo(name: string, kind?: MotionKind, o: MotionOptions = {}): Record<string, string> {
  const attributes: Record<string, string> = { "data-mo": name };
  if (kind) attributes["data-mo-in"] = kind;
  const out = o.out ?? kind;
  if (out) attributes["data-mo-out"] = out;
  if (o.from) attributes["data-mo-from"] = o.from;
  if (o.to) attributes["data-mo-to"] = o.to;
  if (o.trace) attributes["data-mo-trace"] = "";
  if (o.list !== undefined) attributes["data-mo-list"] = o.list;
  if (o.size) attributes["data-mo-size"] = "";
  if (o.value !== undefined) attributes["data-mo-v"] = String(o.value);
  return attributes;
}

/** Milliseconds and curves of `src/styles/tokens.css`, for script-driven motion. */
export const TIME = { fast: 80, base: 140, slow: 220, move: 280, read: 440, trace: 600 } as const;
export const EASE = "cubic-bezier(0.2, 0, 0, 1)";
export const EASE_LEAVE = "cubic-bezier(0.4, 0, 1, 1)";
