import type { CSSProperties } from "react";
import clsx from "clsx";
import { Spinner } from "@/ui";
import { useTx } from "@/platform/i18n";
import styles from "./RunControl.module.css";

export type RunPhase = "idle" | "starting" | "running" | "paused" | "stopping" | "failed";

/** A run's state in a fixed square: a ring while idle, a spinner while it changes, else a dot. */
export function RunMark({ phase, color, agent = false }: { phase: RunPhase; color?: string; agent?: boolean }) {
  const tx = useTx();
  return (
    <span className={styles.mark}>
      {phase === "starting" || phase === "stopping" ? (
        <Spinner size={12} label={phase === "starting" ? tx("Starting…") : tx("Stopping…")} />
      ) : phase === "idle" ? (
        <span className={styles.ring} aria-hidden="true" />
      ) : (
        <span
          className={clsx(styles.dot, agent && styles.pulse)}
          data-phase={phase}
          style={color && phase === "running" ? ({ "--run-dot": color } as CSSProperties) : undefined}
          role="img"
          aria-label={phase === "running" ? tx("Running") : phase === "paused" ? tx("Paused") : tx("Failed")}
        />
      )}
    </span>
  );
}
