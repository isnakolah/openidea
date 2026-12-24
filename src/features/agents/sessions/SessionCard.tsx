/**
 * A row of Sessions' list as a card: the session's state and title (two lines at most), when it
 * was last worked on, a line saying what is going on in the state's colour, then only the facts
 * that say something: which window it was in, where it works when that isn't the main checkout,
 * work it hasn't landed, its issue. Hovering or focusing it shows Open in place of the time.
 */
import clsx from "clsx";
import type { MouseEvent } from "react";
import type { AgentEntry, AgentWorkStatus } from "@/bindings";
import { useTx, type tx as Tx } from "@/platform/i18n";
import { formatBinding } from "@/platform/keymap";
import { withoutName } from "@/platform/titles";
import { Icon, Spinner, tooltipAttrs } from "@/ui";
import { currentStep } from "../agentWidget";
import { age, providerIcon } from "../model";
import { useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { type Awaiting, useAwaiting } from "./attention";
import { lastAgentText, statusLine } from "./SessionDetails";
import { StateMark, TagChip, ThreadCount, useRowWorkflow } from "./SessionRow";
import type { RowKind, SessionRow } from "./sessionsModel";
import { useWorkStatus } from "./sessionsState";
import { MiniStageBar } from "./StageBar";
import { prLabel } from "./workflowModel";
import styles from "./Sessions.module.css";

/** The first line of a message with something in it, without its Markdown marks. */
function firstLine(text: string): string {
  const line = text.split("\n").find((l) => l.trim()) ?? "";
  return line.replace(/[*_`#>]/g, "").trim();
}

/** What is going on in the session, in a line: what it asks, what it does, how it ended. */
export function cardLine(
  row: SessionRow,
  status: AgentWorkStatus | undefined,
  entries: readonly AgentEntry[] | undefined,
  awaits: Awaiting | null,
  tx: typeof Tx,
): string {
  const task = row.task;
  if (!task || row.kind === "removed") return statusLine(row, status, entries, Date.now(), tx, awaits);
  switch (row.kind) {
    case "waiting": {
      const asked = pendingRequest(entries);
      if (asked) return tx`Asks: ${firstLine(asked.text)}`;
      if (awaits === "commit") return tx("Waiting for you to commit what it prepared");
      if (awaits === "push") return tx("Waiting for you to push what it prepared");
      return tx("Waiting for you");
    }
    case "running": {
      const step = currentStep(entries);
      const doing = step ? ("title" in step ? step.title : tx(step.status)) : null;
      return doing ? tx`Running · ${doing}` : tx("Running");
    }
    case "failed":
      return statusLine(row, status, entries, Date.now(), tx, awaits);
    default: {
      const last = lastAgentText(entries);
      const said = last ? firstLine(last) : "";
      return said ? tx`Finished · ${said}` : tx("Finished");
    }
  }
}

const LINE_TONE: Record<RowKind, string | undefined> = {
  waiting: styles.lineOrange,
  failed: styles.lineRed,
  running: styles.lineBlue,
  ready: styles.lineMuted,
  removed: styles.lineMuted,
  external: styles.lineMuted,
  new: styles.lineBlue,
  suggestion: styles.lineOrange,
};

/** The colour of a row's state line, for the chat pane's header to say it the same way. */
export const lineTone = (kind: RowKind) => LINE_TONE[kind];

/** The state line of a row, read from its conversation and its work. */
export function useCardLine(row: SessionRow): string {
  const tx = useTx();
  const id = row.task?.id;
  const entries = useAgents((s) => (id ? s.entries.get(id) : undefined));
  const status = useWorkStatus(id);
  const awaits = useAwaiting(id);
  return cardLine(row, status, entries, awaits, tx);
}

/** Where the session works, when that says something: its branch, or what a new row starts from. */
function Place({ row }: { row: SessionRow }) {
  const tx = useTx();
  if (row.chip === "local" || !row.place) {
    return row.external?.providerName ? (
      <span className={styles.cardFact}>
        <Icon name={providerIcon(row.external.provider)} size={11} />
        {row.external.providerName}
      </span>
    ) : null;
  }
  const branch = row.chip === "worktree" || row.chip === "removed";
  return (
    <span className={styles.cardPlace} title={row.place}>
      <Icon name={branch ? "branch" : "folder"} size={11} />
      <span className={clsx(styles.cardPlaceText, branch && styles.mono)}>
        {row.chip === "new" || row.chip === "suggestion" ? tx(row.place) : row.place}
      </span>
    </span>
  );
}

const TAG_TEXT = { current: "This window", previous: "Previous" } as const;

export function SessionCard({
  row,
  dot,
  selected,
  onSelect,
  onOpen,
  onContextMenu,
}: {
  row: SessionRow;
  dot: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: (e: MouseEvent) => void;
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const tx = useTx();
  const line = useCardLine(row);
  const flow = useRowWorkflow(row);
  const stamp = row.kind === "new" ? 0 : (row.task?.updatedMs ?? row.task?.createdMs ?? row.external?.updatedMs ?? 0);
  const when = stamp ? age(stamp) : null;
  const opens = row.kind !== "new" && row.kind !== "suggestion";
  const openKey = formatBinding("Shift+Enter");
  const work = row.work && row.work.tone !== "grey" ? row.work : null;
  const unreadLabel = tx("Unread");
  return (
    <div className={clsx(styles.cardItem, selected && styles.cardItemSelected)}>
      <button
        type="button"
        id={`session-row-${row.id}`}
        role="option"
        aria-selected={selected}
        aria-description={line}
        tabIndex={-1}
        className={clsx(styles.card, selected && styles.cardSelected)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onSelect}
        onDoubleClick={onOpen}
        onContextMenu={onContextMenu}
      >
        <span className={styles.cardHead}>
          <span className={styles.cardMark} data-row-mark="">
            {row.external ? (
              row.external.importing ? (
                <Spinner size={12} />
              ) : (
                <Icon name={providerIcon(row.external.provider)} size={14} />
              )
            ) : (
              <StateMark kind={row.kind} />
            )}
          </span>
          <span className={clsx(styles.cardTitle, row.kind === "removed" && styles.rowTitleDim)} title={row.title}>
            {withoutName(row.issue ?? "", row.title) || row.title}
          </span>
          <span className={styles.cardWhen} data-row-when="">
            {row.background && (
              <span className={styles.rowCue} {...tooltipAttrs(tx("Running in the background"))}>
                <Icon name={row.background} size={12} label={tx("Running in the background")} />
              </span>
            )}
            {when}
            {dot && <span className={styles.rowDot} role="img" aria-label={unreadLabel} title={unreadLabel} />}
          </span>
        </span>
        {line && (
          <span className={clsx(styles.cardLine, LINE_TONE[row.kind])} title={line}>
            {line}
          </span>
        )}
        <span className={styles.cardMeta}>
          {row.tag && <span className={styles.cardTag}>{tx(TAG_TEXT[row.tag])}</span>}
          {flow?.tag && <TagChip tag={flow.tag} />}
          {flow?.progress && <MiniStageBar progress={flow.progress} tone={flow.tone} note={flow.note} />}
          {flow?.pr && <span className={styles.prChip}>{prLabel(flow.pr)}</span>}
          {flow?.pr && <ThreadCount pr={flow.pr} />}
          <Place row={row} />
          {work && <span className={clsx(styles.cardFact, styles[`tone_${work.tone}`])}>{tx(work.label)}</span>}
          {row.issue && <span className={styles.issue}>{row.issue}</span>}
        </span>
      </button>
      {opens && (
        <button
          type="button"
          tabIndex={-1}
          className={styles.cardOpen}
          aria-label={tx`Open ${row.title}`}
          title={tx`Open Session (${openKey})`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onOpen}
        >
          {tx("Open")}
          <span className={styles.cardOpenKey}>{openKey}</span>
        </button>
      )}
    </div>
  );
}
