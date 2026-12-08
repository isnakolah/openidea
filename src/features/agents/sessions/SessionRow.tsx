/** A row of Sessions' list: the session's state, name and tag, then where it works and its unlanded work. */
import clsx from "clsx";
import type { MouseEvent, ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, Spinner } from "@/ui";
import { age, providerIcon, taskAttentionTone, taskStatusLabel } from "../model";
import type { RowKind, SessionRow } from "./sessionsModel";
import styles from "./Sessions.module.css";

const CHIP_LABEL = {
  worktree: "Worktree",
  local: "Local",
  removed: "Removed",
  new: "New",
  suggestion: "Suggestion",
} as const;

export function StateMark({ kind }: { kind: RowKind }) {
  switch (kind) {
    case "waiting":
      return <span className={styles.markWaiting} aria-hidden="true" />;
    case "failed":
      return <Icon name="error" size={14} />;
    case "running":
      return <Spinner size={12} />;
    case "ready":
      return <Icon name="success" size={14} />;
    case "removed":
      return <span className={styles.markRemoved} aria-hidden="true" />;
    case "new":
      return <Icon name="plus" size={14} className={styles.markNew} />;
    case "suggestion":
      return <Icon name="bulb" size={14} className={styles.markSuggestion} />;
    case "external":
      return null;
  }
}

/** An external row's mark: its agent, as Import Sessions… shows it, or a spinner while it imports. */
function ExternalMark({ row }: { row: SessionRow }) {
  const ext = row.external!;
  if (ext.importing) return <Spinner size={12} />;
  return <Icon name={providerIcon(ext.provider)} size={14} />;
}

/** The chip of a row: where it works, or for an external row the agent other than Claude that recorded it. */
function Chip({ row }: { row: SessionRow }) {
  const tx = useTx();
  if (row.chip === "external")
    return row.external?.providerName ? <span className={styles.chip}>{row.external.providerName}</span> : null;
  return (
    <span className={clsx(styles.chip, styles[`chip_${row.chip}`])}>
      <Icon name="folder" size={10} />
      {tx(CHIP_LABEL[row.chip])}
    </span>
  );
}

/** Whether a row has a second line: an external session at the project root, by Claude, has none. */
export function hasRowLine(row: SessionRow) {
  if (!row.external) return true;
  return !!(row.external.providerName || row.issue || row.place || row.work);
}

/**
 * A row's content: state, name, tag and the dot of a session that wants a look, then where it
 * works and its unlanded work. Sessions' list and the Agents panel lay it out the same way.
 */
export function SessionRowBody({ row, dot, title }: { row: SessionRow; dot?: boolean; title?: ReactNode }) {
  const tx = useTx();
  const stamp = row.kind === "new" ? 0 : (row.task?.updatedMs ?? row.task?.createdMs ?? row.external?.updatedMs ?? 0);
  // A session that failed, stopped or waits says so; a plain finished one is just unread.
  const outcome = row.task && taskAttentionTone(row.task, true) !== "success" ? taskStatusLabel(row.task) : null;
  const dotLabel = tx(outcome ?? "Unread");
  const when = stamp ? age(stamp) : null;
  return (
    <span className={styles.rowBody}>
      <span className={styles.rowMark} data-row-mark="">
        {row.external ? <ExternalMark row={row} /> : <StateMark kind={row.kind} />}
      </span>
      <span className={styles.rowName}>
        <span className={clsx(styles.rowTitle, row.kind === "removed" && styles.rowTitleDim)}>
          {title ?? row.title}
        </span>
        {row.tag && <span className={styles.rowTag}>{tx(row.tag)}</span>}
        {dot && <span className={styles.rowDot} role="img" aria-label={dotLabel} title={dotLabel} />}
      </span>
      <span className={styles.rowWhen} data-row-when="">
        {when}
      </span>
      {hasRowLine(row) && (
        <span className={styles.rowLine}>
          <Chip row={row} />
          {row.issue && <span className={styles.issue}>{row.issue}</span>}
          <span className={styles.place}>{row.place}</span>
          <span className={styles.spacer} />
          {row.work && <span className={clsx(styles.work, styles[`tone_${row.work.tone}`])}>{tx(row.work.label)}</span>}
        </span>
      )}
    </span>
  );
}

export function SessionRowView({
  row,
  dot,
  selected,
  onSelect,
  onOpen,
}: {
  row: SessionRow;
  dot: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: (e: MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      id={`session-row-${row.id}`}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      className={clsx(styles.row, selected && styles.rowSelected)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      <SessionRowBody row={row} dot={dot} />
    </button>
  );
}
