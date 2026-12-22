/** Moving frames lines them up with the edges and centres of the frames around them. */
import type { Rect } from "./viewport";

export interface Guide {
  axis: "x" | "y";
  /** The line's place on its axis, and its ends on the other. */
  at: number;
  from: number;
  to: number;
}
export interface Snap {
  dx: number;
  dy: number;
  guides: Guide[];
}

const near = 0.01;

function lineUp(start: number, size: number, others: readonly { start: number; size: number }[], within: number) {
  let best: number | null = null;
  for (const mine of [start, start + size / 2, start + size])
    for (const o of others)
      for (const theirs of [o.start, o.start + o.size / 2, o.start + o.size]) {
        const by = theirs - mine;
        if (Math.abs(by) <= within && (best === null || Math.abs(by) < Math.abs(best))) best = by;
      }
  return best;
}

/**
 * Where `moving`, already moved by (`dx`, `dy`), lands: on the closest line within `within` of the
 * canvas, else on a whole pixel.
 */
export function snapMove(moving: Rect, dx: number, dy: number, others: readonly Rect[], within: number): Snap {
  const x = moving.x + dx;
  const y = moving.y + dy;
  const bx = lineUp(
    x,
    moving.width,
    others.map((o) => ({ start: o.x, size: o.width })),
    within,
  );
  const by = lineUp(
    y,
    moving.height,
    others.map((o) => ({ start: o.y, size: o.height })),
    within,
  );
  const placed: Rect = {
    ...moving,
    x: bx === null ? Math.round(x) : x + bx,
    y: by === null ? Math.round(y) : y + by,
  };
  const guides: Guide[] = [];
  const add = (axis: "x" | "y") => {
    const start = axis;
    const size = axis === "x" ? "width" : "height";
    const across = axis === "x" ? "y" : "x";
    const length = axis === "x" ? "height" : "width";
    for (const at of [placed[start], placed[start] + placed[size] / 2, placed[start] + placed[size]]) {
      const on = others.filter((o) =>
        [o[start], o[start] + o[size] / 2, o[start] + o[size]].some((line) => Math.abs(line - at) < near),
      );
      if (!on.length) continue;
      const all = [placed, ...on];
      guides.push({
        axis,
        at,
        from: Math.min(...all.map((r) => r[across])),
        to: Math.max(...all.map((r) => r[across] + r[length])),
      });
    }
  };
  if (bx !== null) add("x");
  if (by !== null) add("y");
  return { dx: placed.x - moving.x, dy: placed.y - moving.y, guides };
}
