/**
 * A row of Sessions' list: the session's state, name and tag, then where it works and its
 * unlanded work. In a project with a workflow, the second line starts with the session's tag,
 * its stage and its pull request.
 */
import clsx from "clsx";
import type { MouseEvent, ReactNode } from "react";
import type { PrRef, SessionTag } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Icon, Spinner, tooltipAttrs } from "@/ui";
import { useBrowserActivity, type BrowserActivity } from "@/workbench/contributions";
import { age, providerIcon, taskAttentionTone, taskStatusLabel } from "../model";
import type { RowKind, SessionRow } from "./sessionsModel";
import { MiniStageBar } from "./StageBar";
import { usePrThreadsOf } from "./prThreads";
import { useAgents } from "../store";
import { worksElsewhere } from "../sessionArrival";
import {
  hasUnsentReview,
  prLabel,
  sessionStages,
  stageNote,
  stageProgress,
  stageTone,
  TAG_LABEL,
} from "./workflowModel";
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

/** A session's tag, as its row and the details pane show it. */
export function TagChip({ tag }: { tag: SessionTag }) {
  const tx = useTx();
  return <span className={clsx(styles.tagChip, styles[`tag_${tag}`])}>{tx(TAG_LABEL[tag])}</span>;
}

/** The session's tag, stage and pull request, in a project with a workflow. */
function useRowWorkflow(row: SessionRow) {
  const workflow = useProjectWorkflow((s) => s.workflow);
  const flow = workflow ? row.task?.workflow : null;
  const open = usePrThreadsOf(flow?.pr ?? null)?.open ?? 0;
  const id = row.task?.id;
  const reviewUnsent = useAgents((s) => flow?.tag === "review" && !!id && hasUnsentReview(s.entries.get(id)));
  if (!flow) return null;
  const tag = flow.tag ?? null;
  return {
    tag,
    progress: stageProgress(flow, sessionStages(workflow, tag)),
    pr: flow.pr ?? null,
    tone: stageTone(row.kind, open),
    note: stageNote(row.kind, reviewUnsent),
  };
}

/** "2 threads open" after the PR chip, once Sessions has read the pull request's threads. */
function ThreadCount({ pr }: { pr: PrRef }) {
  const tx = useTx();
  const open = usePrThreadsOf(pr)?.open ?? 0;
  if (!open) return null;
  return <span className={styles.threadCount}>{open === 1 ? tx("1 thread open") : tx`${open} threads open`}</span>;
}

/** `Typing into Email`, as a line of its own starts: the browser says it after "Claude · ". */
const sentence = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** What the session does in its workspace's browser, and whether that workspace is on screen. */
function BrowserDoing({ activity, offScreen }: { activity: BrowserActivity; offScreen: boolean }) {
  const tx = useTx();
  const where = tx(offScreen ? "Off screen" : "On screen");
  return (
    <>
      <span className={styles.browserDoing} title={`${activity.doing ?? tx("Browser")} · ${activity.address}`}>
        <Icon name="web" size={10} />
        <span className={styles.browserText}>
          {sentence(activity.doing ?? tx("Browser"))} ·{" "}
          <span className={styles.browserAddress}>{activity.address}</span>
        </span>
      </span>
      <span className={styles.browserWhere}>{where}</span>
    </>
  );
}

/** A swarm coordinator's cue: the swarm icon, then the team's status when it stands out. */
function SwarmCue({ row }: { row: SessionRow }) {
  const tx = useTx();
  const status = row.swarm?.status;
  if (!row.task || !row.swarm?.coordinator) return null;
  const label =
    status === "needsInput"
      ? tx("A member needs input")
      : status === "stopped"
        ? tx("Stopped")
        : status
          ? tx(taskStatusLabel({ ...row.task, status }))
          : null;
  return (
    <>
      <span className={styles.rowCue} {...tooltipAttrs(tx("Swarm"))}>
        <Icon name="swarm" size={12} label={tx("Swarm")} />
      </span>
      {label && (
        <span className={clsx(styles.rowSwarm, status === "needsInput" && styles.rowSwarmAttention)}>{label}</span>
      )}
    </>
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
  const flow = useRowWorkflow(row);
  const browser = useBrowserActivity((s) => (row.task ? s.byTask.get(row.task.id) : undefined));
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
        <SwarmCue row={row} />
      </span>
      <span className={styles.rowWhen} data-row-when="">
        {row.background && (
          <span className={styles.rowCue} {...tooltipAttrs(tx("Running in the background"))}>
            <Icon name={row.background} size={12} label={tx("Running in the background")} />
          </span>
        )}
        {when}
      </span>
      {hasRowLine(row) && (
        <span className={styles.rowLine}>
          {flow?.tag && <TagChip tag={flow.tag} />}
          {flow?.progress && <MiniStageBar progress={flow.progress} tone={flow.tone} note={flow.note} />}
          {flow?.pr && <span className={styles.prChip}>{prLabel(flow.pr)}</span>}
          {flow?.pr && <ThreadCount pr={flow.pr} />}
          <Chip row={row} />
          {/* A session at a stage says where it is; the branch would only crowd the line. */}
          {!flow?.progress && row.issue && <span className={styles.issue}>{row.issue}</span>}
          {!flow?.progress && <span className={styles.place}>{row.place}</span>}
          {browser && row.task && <BrowserDoing activity={browser} offScreen={worksElsewhere(row.task)} />}
          <span className={styles.spacer} />
          {!flow?.progress && row.work && (
            <span className={clsx(styles.work, styles[`tone_${row.work.tone}`])}>{tx(row.work.label)}</span>
          )}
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
  onContextMenu,
}: {
  row: SessionRow;
  dot: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: (e: MouseEvent) => void;
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void;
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
      onContextMenu={onContextMenu}
    >
      <SessionRowBody row={row} dot={dot} />
    </button>
  );
}
