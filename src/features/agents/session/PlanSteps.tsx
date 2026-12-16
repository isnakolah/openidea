import clsx from "clsx";
import type { AgentPlanItem } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui/icons";
import styles from "./PlanSteps.module.css";

type Step = "done" | "current" | "pending";

/** Steps drawn as bars; a longer plan shows its share of them. */
const MAX_BARS = 8;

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

/** How far a plan is, as a row of bars: done, the current one, then those to come. */
export function PlanBars({ items, className }: { items: readonly AgentPlanItem[]; className?: string }) {
  const done = items.filter((i) => i.status === "completed").length;
  const bars = Math.min(items.length, MAX_BARS);
  const filled = Math.floor((done / Math.max(items.length, 1)) * bars);
  return (
    <span className={clsx(styles.bars, className)} aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a bar is its position
        <span key={i} className={clsx(i < filled ? styles.barDone : i === filled && styles.barNow)} />
      ))}
    </span>
  );
}
