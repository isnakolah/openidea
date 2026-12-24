/** The state of a task, and of a ticket in Jira, as every view of the factory draws it: with `StatusMark`. */
import { useTx } from "@/platform/i18n";
import type { JiraStatus as Status, TaskState } from "@/platform/ipc";
import { jiraStage } from "@/platform/jiraStatus";
import { StatusMark, tooltipAttrs, type StatusKind, type StatusMarkProps } from "@/ui";
import styles from "./TaskStatus.module.css";
import { stateWord } from "./ui";

const KINDS: Record<TaskState, StatusKind> = {
  planned: "todo",
  building: "progress",
  testing: "testing",
  review: "review",
  needsYou: "needsYou",
  done: "done",
};

export const kindOf = (state: TaskState): StatusKind => KINDS[state];

type Look = Pick<StatusMarkProps, "iconOnly" | "tip" | "size" | "look" | "rolls" | "className">;

/** `failed`: a check of what was built last failed; the word still says where the task is. */
export function TaskStatus({ state, failed, tip, ...look }: Look & { state: TaskState; failed?: boolean }) {
  const tx = useTx();
  const word = tx(stateWord(state));
  const whole = failed ? tx`${word}, a check failed` : word;
  return (
    <StatusMark
      kind={failed ? "failed" : kindOf(state)}
      label={look.iconOnly ? whole : word}
      tip={tip === undefined ? whole : tip}
      {...look}
    />
  );
}

/** A status by the name Jira has for it. Its category is not known everywhere. */
export function JiraStatus({
  status,
  tip,
  ...look
}: Look & { status: Pick<Status, "name"> & Partial<Pick<Status, "category">> }) {
  const tx = useTx();
  const inJira = tx`${status.name} in Jira`;
  return (
    <StatusMark
      kind={jiraStage(status)}
      label={look.iconOnly ? inJira : status.name}
      tip={tip === undefined ? inJira : tip}
      {...look}
    />
  );
}

/**
 * In the header of a task or a ticket. `needsYou`: it waits for an answer, wherever it stands. `failed` as in
 * {@link TaskStatus}. `stuck`: nobody goes on with it. `jira`: it is a ticket alone, with this status there;
 * `null` while that is not known.
 */
export function StatusChip({
  state = "planned",
  needsYou,
  failed,
  stuck,
  jira,
}: {
  state?: TaskState;
  needsYou?: boolean;
  failed?: boolean;
  stuck?: boolean;
  jira?: (Pick<Status, "name"> & Partial<Status>) | null;
}) {
  const tx = useTx();
  const said = (): [kind: StatusKind, word: string, tip: string] => {
    if (jira !== undefined)
      return jira ? [jiraStage(jira), jira.name, tx`${jira.name} in Jira`] : ["neutral", "Jira", tx("Status")];
    const own = tx(stateWord(state));
    if (state === "needsYou") return ["needsYou", own, tx("Waits for your answer")];
    if (needsYou) return ["needsYou", tx("Needs you"), tx`${own}, waits for your answer`];
    if (stuck) return ["stuck", tx("Stuck"), tx("Nobody goes on with it")];
    if (failed) return ["failed", own, tx`${own}, a check failed`];
    return [kindOf(state), own, tx`Status: ${own}`];
  };
  const [kind, word, tip] = said();
  return (
    <span className={styles.chip} data-chip="" {...tooltipAttrs(tip, undefined, true)}>
      <StatusMark kind={kind} label={word} tip={null} rolls className={styles.mark} />
    </span>
  );
}
