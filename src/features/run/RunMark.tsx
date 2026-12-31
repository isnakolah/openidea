import type { CSSProperties } from "react";
import clsx from "clsx";
import { Icon, Spinner } from "@/ui";
import { useTx } from "@/platform/i18n";
import type { RunOwner } from "@/platform/ipc";
import { RunFace } from "./RunFace";
import styles from "./RunControl.module.css";

export type RunPhase = "idle" | "starting" | "waiting" | "running" | "paused" | "stopping" | "failed";

/** What the mark of a place says, in a word: it fades over when this changes. */
export function markOf(phase: RunPhase, owner: RunOwner): string {
  if (phase === "running") return owner.kind === "you" ? "you" : `${owner.kind}:${owner.role ?? owner.name}`;
  return phase === "starting" ? "idle" : phase;
}

/**
 * The title bar's mark: the configuration's icon with its state on the corner, a small x when it
 * failed. With a factory, whose run it is shows as a face.
 */
export function KindMark({
  phase,
  icon,
  owner,
  color,
  agent = false,
}: {
  phase: RunPhase;
  icon: string;
  owner?: RunOwner;
  color?: string;
  agent?: boolean;
}) {
  const tx = useTx();
  if (phase === "running" && owner && owner.kind !== "you")
    return (
      <span className={styles.kind}>
        <RunFace owner={owner} />
      </span>
    );
  if (phase === "waiting" && owner)
    return (
      <span className={styles.kind}>
        <Icon name="hourglass" size={14} className={styles.waits} label={tx("Waits")} />
      </span>
    );
  if (phase === "stopping" || (!owner && (phase === "starting" || phase === "waiting")))
    return (
      <span className={styles.kind}>
        <Spinner size={12} label={phase === "stopping" ? tx("Stopping…") : tx("Starting…")} />
      </span>
    );
  return (
    <span className={styles.kind}>
      <Icon name={icon} size={16} />
      {phase === "failed" ? (
        <span className={styles.failedMark} role="img" aria-label={tx("Failed")}>
          <Icon name="close" size={14} />
        </span>
      ) : (
        (phase === "running" || phase === "paused") && (
          <span
            className={clsx(styles.corner, agent && styles.pulse)}
            data-phase={phase}
            style={color && phase === "running" ? ({ "--run-dot": color } as CSSProperties) : undefined}
            role="img"
            aria-label={phase === "running" ? tx("Running") : tx("Paused")}
          />
        )
      )}
    </span>
  );
}

/** A run's state in a fixed square: a ring while idle, a spinner while it changes, else a dot. */
export function RunMark({ phase, color, agent = false }: { phase: RunPhase; color?: string; agent?: boolean }) {
  const tx = useTx();
  return (
    <span className={styles.mark}>
      {phase === "starting" || phase === "waiting" || phase === "stopping" ? (
        <Spinner size={12} label={phase !== "stopping" ? tx("Starting…") : tx("Stopping…")} />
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
