/** How far a limit is used, in one thin bar. The numbers beside it say the same in words. */
import type { CSSProperties } from "react";
import type { Tone } from "./limits";
import styles from "./limits.module.css";

export interface UseBarProps {
  /** Shares of the limit in percent, one after the other. */
  ide?: number;
  project: number;
  /** Kept for running tasks beyond what they use. */
  held?: number;
  /** The most of today, or where an even pace would be. */
  mark?: number | null;
  /** The mark is a pace, which is quieter than a peak. */
  pace?: boolean;
  tone?: Tone;
}

const at = (percent: number) => ({ "--to": `${Math.min(100, Math.max(0, percent))}%` }) as CSSProperties;

export function UseBar({ ide = 0, project, held = 0, mark = null, pace, tone = "ok" }: UseBarProps) {
  // Each part lies over the next one and ends where its share does.
  return (
    <span className={styles.bar} data-tone={tone} aria-hidden="true">
      <span className={styles.track}>
        {held > 0 && <i className={styles.reserved} style={at(ide + project + held)} />}
        <i className={styles.used} style={at(ide + project)} />
        {ide > 0 && <i className={styles.ide} style={at(ide)} />}
      </span>
      {mark !== null && (
        <span className={styles.marks}>
          <i className={styles.mark} data-pace={pace ? "" : undefined} style={at(mark)} />
        </span>
      )}
    </span>
  );
}
