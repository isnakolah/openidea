/**
 * Shows a drawing of a fixed size scaled down to the width it is given, never wider, so that a
 * map never scrolls sideways. It is never scaled up.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./sections.module.css";

export function FitWidth({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(width);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const scale = width > 0 ? Math.min(1, room / width) : 1;
  return (
    <div ref={frame} className={styles.fit} style={{ height: height * scale }}>
      <div className={styles.fitInner} style={{ width, transform: scale < 1 ? `scale(${scale})` : undefined }}>
        {children}
      </div>
    </div>
  );
}
