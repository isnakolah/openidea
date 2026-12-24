/** One row of the agents' list, wherever it is drawn: how it stands, its name, what happens, since when. */
import type { ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { HighlightedText, Icon, Spinner, StatusMark } from "@/ui";
import type { AgentMark, AgentRow } from "@/workbench/contributions";
import styles from "./AgentRowBody.module.css";

const MARK_TEXT: Record<AgentMark, string> = {
  asks: "Needs you",
  working: "Working",
  waiting: "Waiting",
  failed: "Failed",
  unread: "Finished, unread",
  done: "Finished",
  paused: "Paused",
};

function drawn(mark: AgentMark): ReactNode {
  switch (mark) {
    case "asks":
      return <StatusMark kind="needsYou" />;
    case "working":
      return <Spinner size={12} />;
    case "waiting":
      return <StatusMark kind="waiting" />;
    case "failed":
      return <Icon name="error" size={14} />;
    case "paused":
      return <Icon name="pause" size={14} />;
    case "unread":
      return (
        <>
          <Icon name="success" size={14} />
          <span className={styles.dot} />
        </>
      );
    case "done":
      return <Icon name="success" size={14} className={styles.seen} />;
  }
}

export function AgentRowMark({ mark }: { mark: AgentMark }) {
  const tx = useTx();
  return (
    <span className={styles.mark} role="img" aria-label={tx(MARK_TEXT[mark])} data-mark={mark}>
      <span className={styles.drawn} aria-hidden="true">
        {drawn(mark)}
      </span>
    </span>
  );
}

/** The state's word is said once: beside its mark, or as the mark's name where the row says something else. */
function RowEnd({ end, state }: Pick<AgentRow, "end" | "state">) {
  if (!state) return end;
  if (end === state.word) return <StatusMark kind={state.kind} label={end} tip={state.about ?? null} size={12} />;
  return (
    <>
      <StatusMark kind={state.kind} label={state.about ?? state.word} iconOnly size={12} />
      {end}
    </>
  );
}

export function AgentRowBody({
  row,
  matches,
  end,
  className,
}: {
  row: AgentRow;
  /** Where the typed text is in the title. */
  matches?: number[] | null;
  /** In place of the row's own end. */
  end?: ReactNode;
  className?: string;
}) {
  return (
    <span className={clsx(styles.body, row.mark === "asks" && styles.asks, className)}>
      <AgentRowMark mark={row.mark} />
      {matches?.length ? (
        <HighlightedText className={styles.title} text={row.title} indices={matches} />
      ) : (
        <span className={styles.title}>{row.title}</span>
      )}
      <span className={styles.note}>{row.note}</span>
      {(end ?? row.end ?? row.state) !== undefined && (
        <span className={styles.end}>{end ?? <RowEnd end={row.end} state={row.state} />}</span>
      )}
    </span>
  );
}
