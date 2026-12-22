/** The time line of a clip or of the last minute: where it is, what happened, and a handle to drag. */
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { IconButton } from "@/ui";
import { timeOf } from "./model";
import styles from "./Game.module.css";

export interface TrackMark {
  ms: number;
  label?: string;
  bad?: boolean;
}

export interface TrackProps {
  ms: number;
  durationMs: number;
  marks: readonly TrackMark[];
  playing: boolean;
  onPlay: (() => void) | null;
  playTitle: string;
  onSeek: (ms: number) => void;
  children?: ReactNode;
}

const STEP_MS = 250;

export function Track({ ms, durationMs, marks, playing, onPlay, playTitle, onSeek, children }: TrackProps) {
  const tx = useTx();
  const line = useRef<HTMLDivElement>(null);
  const total = Math.max(1, durationMs);
  const at = (value: number) => `${Math.min(100, Math.max(0, (value / total) * 100))}%`;
  const seek = (e: PointerEvent) => {
    const r = line.current?.getBoundingClientRect();
    if (r?.width) onSeek(Math.min(total, Math.max(0, ((e.clientX - r.left) / r.width) * total)));
  };
  const key = (e: KeyboardEvent) => {
    const to = {
      ArrowLeft: ms - STEP_MS,
      ArrowDown: ms - STEP_MS,
      ArrowRight: ms + STEP_MS,
      ArrowUp: ms + STEP_MS,
      PageDown: marks.findLast((m) => m.ms < ms - 1)?.ms ?? 0,
      PageUp: marks.find((m) => m.ms > ms + 1)?.ms ?? total,
      Home: 0,
      End: total,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onSeek(Math.min(total, Math.max(0, to)));
  };
  return (
    <div className={styles.clip} role="group" aria-label={tx("Time")}>
      {onPlay && <IconButton size="small" icon={playing ? "pause" : "run"} title={playTitle} onClick={onPlay} />}
      <span className={styles.time}>{tx`${timeOf(ms)} of ${timeOf(durationMs)}`}</span>
      <div
        ref={line}
        className={styles.track}
        role="slider"
        tabIndex={0}
        aria-label={tx("Moment")}
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(ms)}
        aria-valuetext={timeOf(ms)}
        onKeyDown={key}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && seek(e)}
      >
        <span className={styles.rail} />
        <span className={styles.done} style={{ width: at(ms) }} />
        {marks.map((m) => (
          <span
            key={`${m.ms} ${m.label}`}
            className={clsx(styles.mark, m.bad && styles.markBad, !m.label && styles.markPlain)}
            style={{ left: at(m.ms) }}
          >
            {m.label && <b>{m.label}</b>}
          </span>
        ))}
        <span className={styles.handle} style={{ left: at(ms) }} />
      </div>
      {children}
    </div>
  );
}
