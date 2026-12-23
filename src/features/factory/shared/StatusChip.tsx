/** Where a task is: a ring that fills as the work moves on, alone or with its word. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { CountText } from "@/ui/motion";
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

/**
 * In the header of a task or a ticket. `needsYou`: it waits for an answer, wherever it stands. `failed` as in
 * {@link StatusGlyph}. `stuck`: nobody goes on with it. `jira`: it is a ticket alone, with this status there.
 */
export function StatusChip({
  state,
  needsYou,
  failed,
  stuck,
  jira,
}: {
  state: TaskState;
  needsYou?: boolean;
  failed?: boolean;
  stuck?: boolean;
  jira?: string;
}) {
  const tx = useTx();
  const own = tx(stateWord(state));
  const waits = jira === undefined && (needsYou || state === "needsYou");
  const still = jira === undefined && !!stuck && !waits;
  const word = jira ?? (waits ? tx("Needs you") : still ? tx("Stuck") : own);
  const tip = still
    ? tx("Nobody goes on with it")
    : !waits
      ? tx("Status")
      : state === "needsYou"
        ? tx("Waits for your answer")
        : tx`${own}, waits for your answer`;
  return (
    <span className={styles.chip} data-chip="" {...tooltipAttrs(tip, undefined, true)}>
      {jira === undefined ? (
        <StatusGlyph state={state} failed={failed && !waits && !still} stands={waits || still} />
      ) : (
        <Icon name="ticket" size={14} className={styles.ticket} />
      )}
      <CountText className={styles.word} value={word} />
    </span>
  );
}
