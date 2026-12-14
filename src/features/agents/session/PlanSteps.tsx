import clsx from "clsx";
import type { AgentPlanItem } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui/icons";
import styles from "./PlanSteps.module.css";

type Step = "done" | "current" | "pending";

const stepOf = (item: AgentPlanItem): Step =>
  item.status === "completed" ? "done" : item.status === "in_progress" ? "current" : "pending";

/**
 * An agent's plan as a sequence: a ring for each step to come, the current one marked in the
 * accent, a check for each one done, joined by a line. The conversation and the strip above the
 * composer show it alike.
 */
export function PlanSteps({ items, className }: { items: readonly AgentPlanItem[]; className?: string }) {
  const tx = useTx();
  const label: Record<Step, string> = {
    done: tx("Done"),
    current: tx("In progress"),
    pending: tx("Not started"),
  };
  return (
    <ol className={clsx(styles.steps, className)}>
      {items.map((item, i) => {
        const step = stepOf(item);
        return (
          <li
            // oxlint-disable-next-line react/no-array-index-key -- plan items can repeat; position is the identity
            key={i}
            className={clsx(styles.step, styles[step])}
            aria-current={step === "current" ? "step" : undefined}
          >
            <span className={styles.marker} role="img" aria-label={label[step]}>
              {step === "done" && <Icon name="check" size={10} />}
            </span>
            <span className={styles.text}>{item.content}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** How far a plan is, as a ring that fills; for the plan's one-line summary. */
export function PlanProgress({ done, total }: { done: number; total: number }) {
  const r = 5.5;
  const length = 2 * Math.PI * r;
  const filled = total > 0 ? (done / total) * length : 0;
  return (
    <svg className={styles.progress} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle className={styles.progressTrack} cx="7" cy="7" r={r} />
      <circle
        className={styles.progressFill}
        cx="7"
        cy="7"
        r={r}
        strokeDasharray={`${filled} ${length}`}
        transform="rotate(-90 7 7)"
      />
    </svg>
  );
}
