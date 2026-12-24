import { formatMessage, useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import { TextButtons } from "@/workbench/ChatCard";
import clsx from "clsx";
import { memo } from "react";
import { formatLatencyMs, summarizeProcessEntries, type ObservabilityFacet } from "../observabilityModel";
import styles from "../Session.module.css";
import { formatClockTooltip, formatDuration, formatSentAt } from "../conversation";
import { runDuration, runTimeRange, summarizeWork, workParts, type WorkSummary } from "../timeline";
import { liveStepOf, sameRow, type ProcessRow, type ToolEntryData } from "./conversationRows";
import { Fold } from "./Folds";
import { type RowTask, samePropsExcept } from "./shared";
import { PlanEntry, ThoughtEntry, ToolEntry } from "./toolEntries";

/** "Edited 2 files · Ran 3 commands": top 2 most telling clauses, capped so the summary stays scannable. */
function workSummaryText(
  work: WorkSummary,
  tx: ReturnType<typeof useTx>,
  toolCalls: number,
  hasPlan: boolean,
): string[] {
  const all = workParts(work);
  const top = all.slice(0, 2).map((p) => tx(p.text).replace("{count}", String(p.count)));
  if (all.length > 2) {
    const restCount = all.slice(2).reduce((sum, p) => sum + p.count, 0);
    top.push(tx(restCount === 1 ? "1 other action" : "{count} other actions").replace("{count}", String(restCount)));
  }
  if (!top.length && toolCalls) top.push(`${toolCalls} ${tx(toolCalls === 1 ? "tool call" : "tool calls")}`);
  if (!top.length && work.thoughts) top.push(tx("Reasoning"));
  if (!top.length && hasPlan) top.push(tx("Plan"));
  return top;
}

function memoryLabel(calls: ToolEntryData[], tx: ReturnType<typeof useTx>) {
  const reads = calls.every((call) => (call.attribution?.memoryOp ?? call.kind) === "read");
  if (!reads) return formatMessage(tx("Memory ×{count}"), { count: calls.length });
  return calls.length === 1 ? tx("1 memory read") : formatMessage(tx("{count} memory reads"), { count: calls.length });
}

interface ProcessRunProps {
  row: ProcessRow;
  task: RowTask;
  /** Conversation entries key (`task.id` or `entriesKey(task.id, subagent.id)`). */
  sessionKey?: string;
  lastIndex: number;
  busy: boolean;
  /** How long each finished thought took, by entry index. */
  thinking: ReadonlyMap<number, number> | null;
  /** 1-based turn index owning this process run. */
  turnIndex?: number;
  /** Index of the first loaded entry; entry indexes in `row` count from it. */
  offset?: number;
  /** Opens the session usage tab on this turn, on one facet and entry when given. */
  onInspectTurn?: (turn: number, facet?: ObservabilityFacet, focusEntry?: number) => void;
  onDiagramDrawn: () => void;
}

/** Whether the run holds what the agent is doing right now. */
const holdsLive = ({ row, busy, lastIndex }: ProcessRunProps) =>
  busy && row.entries.some(({ index }) => index === lastIndex);

/** The rows, the thought durations and the last entry are rebuilt with every chunk: compare what the run paints. */
const sameRun = samePropsExcept<ProcessRunProps>({
  row: (a, b) => sameRow(a.row, b.row),
  busy: () => true,
  lastIndex: (a, b) => holdsLive(a) === holdsLive(b),
  turnIndex: (a, b) => a.turnIndex === b.turnIndex,
  offset: (a, b) => a.offset === b.offset,
  onInspectTurn: () => true,
  thinking: (a, b) =>
    a.row.entries.every(
      ({ index, entry }) => entry.type !== "thought" || a.thinking?.get(index) === b.thinking?.get(index),
    ),
});

/** Reasoning and tool calls between messages, folded into one row. */
export const ProcessRun = memo(function ProcessRun({
  row,
  task,
  sessionKey,
  lastIndex,
  busy,
  thinking,
  turnIndex = 1,
  offset = 0,
  onInspectTurn,
  onDiagramDrawn,
}: ProcessRunProps) {
  const tx = useTx();
  let toolCount = 0;
  let hasPlan = false;
  for (const { entry } of row.entries) {
    if (entry.type === "tool") toolCount++;
    else if (entry.type === "plan" && entry.items.length > 0) hasPlan = true;
  }
  const rawEntries = row.entries.map(({ entry }) => entry);
  const work = summarizeWork(rawEntries);
  const usage = summarizeProcessEntries(rawEntries);
  const elapsed = runDuration(rawEntries);
  const timeRange = runTimeRange(rawEntries);
  const clockTooltip = timeRange ? formatClockTooltip(timeRange.startMs, timeRange.endMs) : undefined;
  const working = busy && row.entries.some(({ index }) => index === lastIndex);
  const parts = workSummaryText(work, tx, toolCount, hasPlan);
  // What the run is doing now shows on a line of its own under the summary (`LiveStep`);
  // between steps, the counts shimmer.
  const stepping = working && liveStepOf(row, lastIndex, busy) !== null;
  const durationLabel =
    !working && elapsed != null && elapsed >= 1000
      ? tx("Worked {duration}").replace("{duration}", formatDuration(elapsed))
      : null;
  const steps = parts.join(" · ");
  // The row says how long it took and what it used; the steps are inside once the duration replaces them.
  const about = durationLabel ? steps : null;
  // Each count opens the usage tab on its facet; its tooltip lists the calls behind it.
  const stat = (facet: ObservabilityFacet, calls: ToolEntryData[], label: string) => {
    const failed = facet === "trace";
    const details = calls.slice(0, 5).map((call) => {
      const duration =
        call.startedMs != null && call.endedMs != null
          ? formatLatencyMs(Math.max(0, call.endedMs - call.startedMs))
          : null;
      const reason = call.status === "failed" ? call.output?.trim().slice(0, 160).split("\n")[0] : null;
      return [call.title || call.kind, duration, reason].filter(Boolean).join(" · ");
    });
    if (calls.length > details.length) details.push(`+${calls.length - details.length}`);
    const focusEntry = failed ? offset + row.entries.find((item) => item.entry === calls[0])!.index : undefined;
    return (
      <span className={clsx(styles.processStat, failed && styles.processFailed)}>
        <span aria-hidden>·</span>
        {onInspectTurn ? (
          <button
            type="button"
            {...tooltipAttrs(details.join("\n"), undefined, true)}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onInspectTurn(turnIndex, facet, focusEntry);
            }}
          >
            {label}
          </button>
        ) : (
          <span {...tooltipAttrs(details.join("\n"), undefined, true)}>{label}</span>
        )}
      </span>
    );
  };
  const showTrace = !working && !!onInspectTurn && toolCount > 0;
  return (
    <Fold
      id={`run:${row.index}`}
      className={clsx(styles.processRun, styles.process)}
      summary={
        <summary className={styles.processSummary}>
          <Icon name="chevron-right" size={12} className={styles.processChevron} />
          <span className={clsx(styles.processParts, working && !stepping && styles.shimmer)}>
            {durationLabel ?? steps}
          </span>
          {usage.mcp.length > 0 &&
            stat(
              "mcp",
              usage.mcp,
              usage.servers.length > 1
                ? formatMessage(tx("{count} MCP servers"), { count: usage.servers.length })
                : `${usage.servers[0] ?? tx("MCP")} ×${usage.mcp.length}`,
            )}
          {usage.skills.length > 0 &&
            stat(
              "skills",
              usage.skills,
              usage.skillNames.length === 1
                ? tx`Skill: ${usage.skillNames[0]!}`
                : formatMessage(tx("{count} skills"), { count: usage.skillNames.length }),
            )}
          {usage.memory.length > 0 && stat("memory", usage.memory, memoryLabel(usage.memory, tx))}
          {usage.failed.length > 0 &&
            stat("trace", usage.failed, formatMessage(tx("{name} failed"), { name: usage.failed.length }))}
          {/* No +/− or current step here: LiveStep shows the step. */}
          {!working && timeRange && (
            <time
              className={styles.processTime}
              dateTime={new Date(timeRange.startMs).toISOString()}
              {...tooltipAttrs(clockTooltip, undefined, true)}
            >
              {formatSentAt(timeRange.startMs)}
            </time>
          )}
        </summary>
      }
    >
      {() => (
        <div className={styles.processBody}>
          {about && <div className={styles.processAbout}>{about}</div>}
          {row.entries.map(({ index, entry }) =>
            entry.type === "tool" ? (
              <ToolEntry key={index} task={task} entry={entry} entryIndex={index} />
            ) : entry.type === "thought" ? (
              <ThoughtEntry
                key={index}
                task={task}
                sessionKey={sessionKey}
                entryIndex={index}
                text={entry.text}
                startedMs={entry.startedMs ?? null}
                took={thinking?.get(index) ?? null}
                working={busy && index === lastIndex}
                onDiagramDrawn={onDiagramDrawn}
              />
            ) : entry.type === "plan" ? (
              <PlanEntry key={index} items={entry.items} explanation={entry.explanation} foldId={`plan:${index}`} />
            ) : null,
          )}
          {showTrace && (
            <TextButtons
              buttons={[
                {
                  id: "trace",
                  label: tx("Open Trace"),
                  detail: tx("Inspect turn trace and tool attribution"),
                  kind: "link",
                  run: () => onInspectTurn(turnIndex),
                },
              ]}
            />
          )}
        </div>
      )}
    </Fold>
  );
}, sameRun);
