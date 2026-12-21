/**
 * The trail of a session: one row per call, grouped by phase (Understand, Implement, Dev QA,
 * Commit) with what the agent said between them. An IDE tool's row names the window it works in
 * (Editor, Build, Run, Commit…) and jumps there; the agent's own tools (Read, Grep, Explore…)
 * are quiet rows without one. A call the IDE held while the session is paused says so, and a
 * call that went round the Commit window is marked.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Icon, T } from "@/ui";
import { editorService, toolWindowService } from "@/workbench/contributions";
import clsx from "clsx";
import { useFollow } from "../follow/followStore";
import { goToCall } from "../follow/pacer";
import { usePause } from "../pause";
import {
  callIcon,
  callResult,
  isIdeCall,
  PHASE_LABEL,
  surfaceLabel,
  trailRows,
  trailTarget,
  type TrailRow,
} from "./trailModel";
import styles from "./Trail.module.css";
import { AwaitingRow } from "./WorkingRow";

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

function jump(entry: ToolEntry) {
  const target = trailTarget(entry);
  if (!target) return;
  if (target.kind === "file")
    void editorService().openFile(target.path, {
      ...(target.line !== null ? { selection: { line: target.line, col: 0 } } : {}),
      focus: true,
    });
  else if (target.kind === "toolWindow") toolWindowService().show(target.id, true);
  else void executeAction(target.id);
}

/** How far the user has read: the step a call belongs to is the one shown, was read, or is still ahead. */
function useStepState(task: string, call: string): "shown" | "read" | "unread" | null {
  return useFollow((s) => {
    if (s.task !== task) return null;
    const i = s.steps.findIndex((x) => x.calls.some((c) => c.id === call));
    if (i < 0) return null;
    if (s.open && s.steps[i]!.id === s.at) return "shown";
    return i > s.steps.findIndex((x) => x.id === s.furthest) ? "unread" : "read";
  });
}

function CallRow({ task, entry, last, held }: { task: string; entry: ToolEntry; last: boolean; held: boolean }) {
  const tx = useTx();
  const step = useStepState(task, entry.id);
  const ide = isIdeCall(entry);
  const chip = surfaceLabel(entry.surface);
  const result = callResult(entry);
  const target = trailTarget(entry);
  const label = held
    ? tx("paused")
    : result.tone === "running"
      ? tx("running")
      : result.tone === "failed"
        ? tx("failed")
        : result.text;
  return (
    <button
      type="button"
      className={clsx(styles.row, !ide && styles.own, last && styles.current, step === "shown" && styles.shown)}
      aria-current={step === "shown" ? "step" : undefined}
      disabled={!target && !step}
      title={target ? tx`${entry.title} · open where it happened` : entry.title}
      // A step of the agent's shows as it was then; anything else, where it happened.
      onClick={() => {
        if (!step || !goToCall(entry.id)) jump(entry);
      }}
      data-testid="trail-row"
    >
      <Icon name={callIcon(entry.kind)} size={14} className={styles.icon} />
      <span className={styles.title}>{entry.title}</span>
      {step === "unread" && <span className={styles.unread} role="img" aria-label={tx("Not read yet")} />}
      {entry.outsideCommit && (
        <span className={styles.outside} title={tx("Changed the repository outside the Commit window")}>
          <Icon name="warning" size={12} label={tx("Changed the repository outside the Commit window")} />
        </span>
      )}
      {label && (
        <span
          className={clsx(
            styles.result,
            (held || result.tone === "running") && styles.running,
            result.tone === "failed" && styles.failed,
          )}
        >
          {label}
        </span>
      )}
      {chip && (
        <span className={styles.chip} data-testid="trail-chip">
          <T>{chip}</T>
        </span>
      )}
    </button>
  );
}

function SubagentRow({ entry }: { entry: Extract<AgentEntry, { type: "subagent" }> }) {
  const tx = useTx();
  const working = entry.status === "running" || entry.status === "needsInput";
  return (
    <div className={clsx(styles.row, styles.own, styles.static)}>
      <Icon name="search" size={14} className={styles.icon} />
      <span className={styles.title}>{entry.title ?? entry.description ?? tx("Subagent")}</span>
      {working && (
        <span className={clsx(styles.result, styles.running)}>
          <T>running</T>
        </span>
      )}
    </div>
  );
}

export function Trail({ task, entries }: { task: AgentTask; entries: readonly AgentEntry[] | null }) {
  const tx = useTx();
  const rows = useMemo<TrailRow[]>(() => (entries ? trailRows(entries) : []), [entries]);
  const heldId = usePause((s) => s.states.get(task.id)?.held?.toolUseId ?? null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [rows.length]);
  const lastCall = rows.findLast((r) => r.type === "call")?.key;
  return (
    <>
      <div
        ref={list}
        className={styles.trail}
        role="list"
        aria-label={tx("Agent trail")}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {rows.length === 0 && (
          <div className={styles.empty}>
            <T>No calls yet</T>
          </div>
        )}
        {rows.map((row) => (
          <div key={row.key} role="listitem">
            {row.type === "turn" ? (
              <div className={styles.turn} title={row.text}>
                {row.text}
              </div>
            ) : row.type === "phase" ? (
              <div className={styles.phase} data-testid="trail-phase">
                <T>{PHASE_LABEL[row.phase]}</T>
              </div>
            ) : row.type === "say" ? (
              <div className={styles.say}>{row.text}</div>
            ) : row.type === "call" ? (
              <CallRow task={task.id} entry={row.entry} last={row.key === lastCall} held={heldId === row.entry.id} />
            ) : (
              <SubagentRow entry={row.entry} />
            )}
          </div>
        ))}
      </div>
      <div className={styles.awaiting}>
        <AwaitingRow task={task} />
      </div>
    </>
  );
}
