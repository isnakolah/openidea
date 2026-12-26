/**
 * A small line of one measure over time: one axis, no grid, a 2px line in a recessive ink, or in the
 * status colour that the mark beside it explains. A missing point breaks the line. Pointing at it
 * tells `onHover` which point is under the pointer, so that the number beside it can say its value.
 */
import clsx from "clsx";
import { useState, type PointerEvent } from "react";
import styles from "./parts.module.css";

export type SparkTone = "neutral" | "warning" | "danger";

interface SparklineProps {
  points: readonly (number | null)[];
  /** What it shows, as a sentence: its name for screen readers. */
  label: string;
  tone?: SparkTone;
  width?: number;
  height?: number;
  /** The axis starts at 0, for counts; otherwise it spans what the points span. */
  zero?: boolean;
  onHover?: (index: number | null) => void;
  className?: string;
}

const PAD = 2;

/** The x and y of each point inside `width` × `height`; `null` where a point is missing. */
export function sparkCoordinates(
  points: readonly (number | null)[],
  width: number,
  height: number,
  zero = false,
): ({ x: number; y: number } | null)[] {
  const known = points.filter((p): p is number => p !== null && Number.isFinite(p));
  if (!known.length) return points.map(() => null);
  const low = zero ? Math.min(0, ...known) : Math.min(...known);
  const high = Math.max(...known);
  const span = high - low;
  const step = points.length > 1 ? (width - 2 * PAD) / (points.length - 1) : 0;
  return points.map((p, i) => {
    if (p === null || !Number.isFinite(p)) return null;
    // A flat line stands in the middle, or on the axis when everything is 0.
    const share = span === 0 ? (zero && high === 0 ? 0 : 0.5) : (p - low) / span;
    return { x: points.length > 1 ? PAD + i * step : width / 2, y: height - PAD - share * (height - 2 * PAD) };
  });
}

/** One `M…L…` per unbroken run of points. */
function pathsOf(coordinates: readonly ({ x: number; y: number } | null)[]): string[] {
  const paths: string[] = [];
  let path = "";
  for (const at of coordinates) {
    if (!at) {
      if (path) paths.push(path);
      path = "";
      continue;
    }
    path += `${path ? "L" : "M"}${at.x.toFixed(1)},${at.y.toFixed(1)}`;
  }
  if (path) paths.push(path);
  return paths;
}

export function Sparkline({
  points,
  label,
  tone = "neutral",
  width = 56,
  height = 16,
  zero,
  onHover,
  className,
}: SparklineProps) {
  const [hover, setHover] = useState<number | null>(null);
  const coordinates = sparkCoordinates(points, width, height, zero);
  const last = coordinates.findLastIndex((c) => c !== null);
  const point = (index: number | null) => {
    setHover(index);
    onHover?.(index);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.round(((e.clientX - box.left) / box.width) * (points.length - 1));
    const index = Math.max(0, Math.min(points.length - 1, at));
    if (index !== hover) point(coordinates[index] ? index : null);
  };
  const shown = hover !== null ? coordinates[hover] : null;
  const end = last >= 0 ? coordinates[last] : null;
  return (
    <svg
      className={clsx(styles.spark, styles[`spark-${tone}`], className)}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      onPointerMove={onHover ? move : undefined}
      onPointerLeave={onHover ? () => point(null) : undefined}
    >
      {pathsOf(coordinates).map((d) => (
        <path key={d} d={d} className={styles.sparkLine} />
      ))}
      {shown && <line x1={shown.x} x2={shown.x} y1={0} y2={height} className={styles.sparkCursor} />}
      {(shown ?? end) && <circle cx={(shown ?? end)!.x} cy={(shown ?? end)!.y} r={2} className={styles.sparkDot} />}
    </svg>
  );
}
