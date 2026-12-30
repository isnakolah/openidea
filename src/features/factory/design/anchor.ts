/** A comment stays on what it is about: a place in a frame (0–1 of it), or a point of the page. */
import type { Point } from "./viewport";

export interface Anchor extends Point {
  frame: string | null;
}
