/** A comment stays on what it is about: a place in a frame (0–1 of it), or a point of the page. */
import { toScreen, type Point, type Rect, type View } from "./viewport";

export interface Anchor extends Point {
  frame: string | null;
}

const share = (value: number, start: number, size: number) =>
  size > 0 ? Math.min(1, Math.max(0, (value - start) / size)) : 0;

/** The anchor of a canvas point: on the topmost (last) frame under it, else on the page. */
export function anchorAt(p: Point, frames: readonly (Rect & { id: string })[]): Anchor {
  const on = frames.findLast((f) => p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + f.height);
  return on
    ? { frame: on.id, x: share(p.x, on.x, on.width), y: share(p.y, on.y, on.height) }
    : { frame: null, x: p.x, y: p.y };
}

/** The canvas point of an anchor; `null` when its frame is gone. */
export function placeOf(anchor: Anchor, frames: ReadonlyMap<string, Rect>): Point | null {
  if (anchor.frame === null) return { x: anchor.x, y: anchor.y };
  const f = frames.get(anchor.frame);
  return f ? { x: f.x + anchor.x * f.width, y: f.y + anchor.y * f.height } : null;
}

export function pinOnScreen(anchor: Anchor, frames: ReadonlyMap<string, Rect>, view: View): Point | null {
  const place = placeOf(anchor, frames);
  return place && toScreen(view, place);
}
