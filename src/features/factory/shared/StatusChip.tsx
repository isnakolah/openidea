/** Where a task is: a ring that fills as the work moves on, alone or with its word. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import styles from "./StatusChip.module.css";
import { stateWord } from "./ui";

/** Planned is an empty dashed ring, Done a full green one; waiting for the person is amber. */
export function StatusGlyph({ state, size = 12 }: { state: TaskState; size?: number }) {
  return (
    <span
      className={clsx(styles.glyph, styles[state])}
      style={{ width: size, height: size }}
      data-state={state}
      aria-hidden="true"
    />
  );
}

/** In a task's header. `needsYou`: it waits for an answer, whatever its status. */
export function StatusChip({ state, needsYou }: { state: TaskState; needsYou?: boolean }) {
  const tx = useTx();
  const word = tx(stateWord(state));
  if (needsYou || state === "needsYou") {
    const tip = state === "needsYou" ? tx("Waits for your answer") : tx`${word}, waits for your answer`;
    return (
      <span className={clsx(styles.chip, styles.waits)} {...tooltipAttrs(tip, undefined, true)}>
        <Icon name="bell" size={12} />
        {tx("Needs you")}
      </span>
    );
  }
  return (
    <span className={styles.chip} {...tooltipAttrs("Status")}>
      <StatusGlyph state={state} />
      {word}
    </span>
  );
}
