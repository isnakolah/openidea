/** How far down, or to the side, the canvas is. It has no scrolling element, so the product's scrollbar can't draw it. */
import { useRef, type PointerEvent } from "react";
import clsx from "clsx";
import { clampView, scrollShare, type Around } from "./canvasRules";
import type { Placement } from "./place";
import type { Size, View } from "./viewport";
import styles from "./Canvas.module.css";

const LEAST = 32;

export function CanvasScroll({
  axis,
  view,
  placement,
  screen,
  around,
  onLook,
}: {
  axis: "x" | "y";
  view: View;
  placement: Placement;
  screen: Size;
  around: Around;
  onLook: (view: View) => void;
}) {
  const drag = useRef<{ from: number; view: View } | null>(null);
  const share = scrollShare(view, placement, screen, around, axis);
  if (!share) return null;
  const room = axis === "x" ? screen.width : screen.height;
  const size = Math.max(LEAST, share.size * room);
  const at = (share.at / Math.max(0.0001, 1 - share.size)) * (room - size);
  const pointer = (e: PointerEvent) => (axis === "x" ? e.clientX : e.clientY);
  const move = (from: View, by: number) =>
    onLook(clampView({ ...from, [axis]: from[axis] - by }, placement, screen, around, from));
  return (
    <div
      aria-hidden="true"
      data-canvas-ui=""
      className={clsx(styles.track, axis === "x" && styles.trackAcross)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          const on = pointer(e) - (axis === "x" ? r.left : r.top);
          return move(view, on < at ? -room : room);
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { from: pointer(e), view };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) move(d.view, ((pointer(e) - d.from) / Math.max(1, room - size)) * (share.length - room));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <i style={axis === "x" ? { left: at, width: size } : { top: at, height: size }} />
    </div>
  );
}
