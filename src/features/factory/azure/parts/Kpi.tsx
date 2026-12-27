/**
 * One number of a row of signals: its name, its state and value with the line of the last while,
 * and a word on what it means. Pointing at the line puts the value of that moment in place of the
 * word; a tile that opens something is a button that says where.
 */
import clsx from "clsx";
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { Mark, azStateWord, type AzState } from "./Mark";
import { Sparkline, type SparkTone } from "./Sparkline";
import styles from "./parts.module.css";

interface KpiProps {
  /** Sentence case, no colon: "5xx · api". */
  label: string;
  /** Already formatted: "3.1%", "1.9 s". */
  value: string;
  state?: AzState;
  /** What the value means, or what it was before: "was 0.1% before 10:41". */
  detail?: string;
  points?: readonly (number | null)[];
  /** The line's axis starts at 0. */
  zero?: boolean;
  /** The value and time of one point of the line, shown while it is pointed at. */
  pointText?: (index: number) => string;
  /** Where it leads, for the tooltip: "Opens the failing requests of api". */
  opens?: string;
  onOpen?: () => void;
}

const TONES: Partial<Record<AzState, SparkTone>> = { failing: "danger", watch: "warning", waits: "warning" };

export function Kpi({ label, value, state, detail, points, zero, pointText, opens, onOpen }: KpiProps) {
  const tx = useTx();
  const [hover, setHover] = useState<number | null>(null);
  const word = state ? azStateWord(state) : null;
  const name = [tx`${label}: ${value}`, word, detail].filter(Boolean).join(", ");
  const body = (
    <>
      <span className={styles.kpiLabel}>{label}</span>
      <span className={styles.kpiValue}>
        {state && <Mark state={state} iconOnly tip={null} />}
        <span className={styles.kpiNumber}>{value}</span>
        {points && points.length > 1 && (
          <Sparkline
            points={points}
            zero={zero}
            tone={(state && TONES[state]) ?? "neutral"}
            label={tx`${label}, over time`}
            onHover={pointText ? setHover : undefined}
          />
        )}
      </span>
      <span className={styles.kpiDetail}>{hover !== null && pointText ? pointText(hover) : detail}</span>
    </>
  );
  if (!onOpen)
    return (
      <div className={styles.kpi} role="group" aria-label={name}>
        {body}
      </div>
    );
  return (
    <button
      type="button"
      className={clsx(styles.kpi, styles.kpiButton)}
      aria-label={name}
      onClick={onOpen}
      data-tooltip-focus=""
      {...tooltipAttrs(opens, undefined, true)}
    >
      {body}
    </button>
  );
}
