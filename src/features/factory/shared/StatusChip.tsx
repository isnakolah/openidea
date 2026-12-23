/** Where a task is: a ring that fills as the work moves on, alone or with its word. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import { tooltipAttrs } from "@/ui";
import styles from "./StatusChip.module.css";
import { stateWord } from "./ui";

/**
 * Planned is an empty dashed ring, Done a full green one; waiting for the person is amber. `failed`: a
 * check of what was built last failed. `stands`: nobody works on it although somebody should.
 */
export function StatusGlyph({
  state,
  size = 12,
  failed,
  stands,
}: {
  state: TaskState;
  size?: number;
  failed?: boolean;
  stands?: boolean;
}) {
  return (
    <span
      className={clsx(styles.glyph, styles[state], failed && styles.failed, stands && styles.stands)}
      style={{ width: size, height: size }}
      data-state={state}
      aria-hidden="true"
    />
  );
}

/** In a task's header. `needsYou`: it waits for an answer, wherever it stands. `failed` as in {@link StatusGlyph}. */
export function StatusChip({ state, needsYou, failed }: { state: TaskState; needsYou?: boolean; failed?: boolean }) {
  const tx = useTx();
  const word = tx(stateWord(state));
  const waits = needsYou || state === "needsYou";
  const tip = !waits
    ? tx("Status")
    : state === "needsYou"
      ? tx("Waits for your answer")
      : tx`${word}, waits for your answer`;
  return (
    <span className={styles.chip} {...tooltipAttrs(tip, undefined, true)}>
      <StatusGlyph state={state} failed={failed && !waits} stands={waits} />
      {waits ? tx("Needs you") : word}
    </span>
  );
}
