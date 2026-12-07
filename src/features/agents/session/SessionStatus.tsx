import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentChange, AgentCommit, AgentEntry, AgentTask, Branch } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { call, commands } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import clsx from "clsx";
import { Icon, IconButton, showContextMenu, T, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { AgentBranchPicker } from "../AgentBranchPicker";
import styles from "../Session.module.css";
import { useAgentSettings } from "../agentSettings";
import { branchLabel, hasTaskTerminal, isBusy, statusLabel } from "../model";
import { agentIcon, useAgents } from "../store";
import { taskMenu } from "../taskActions";
import { ContextMeter } from "./ContextMeter";
import { useNow } from "./shared";

/** The task's terminal, at the end of its status line. */
function StatusActions({ task }: { task: AgentTask }) {
  return (
    <span className={styles.statusActions}>
      <IconButton
        size="small"
        icon="terminal"
        title="Terminal"
        onClick={() => void executeAction("terminal.openAt", task.cwd)}
      />
    </span>
  );
}

/** `2540` → `2.5k`, `12400` → `12k`: a count that keeps its size in a narrow status line. */
export function abbreviateCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, "")}k`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`;
  return `${(Math.floor(n / 100_000) / 10).toFixed(1).replace(/\.0$/, "")}M`;
}

/** `42s`, `21m`, `1h 05m`: how long the turn has run, at a glance. */
export function shortDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** A line count, in full where there is room and abbreviated in a narrow session. */
function LineCount({ sign, n, className }: { sign: string; n: number; className?: string }) {
  const short = abbreviateCount(n);
  if (short === String(n)) return <span className={className}>{`${sign}${n}`}</span>;
  return (
    <span className={className}>
      <span className={styles.countFull}>{`${sign}${n}`}</span>
      <span className={styles.countShort} aria-hidden>{`${sign}${short}`}</span>
    </span>
  );
}

/** When the running turn started: its message's send time, while no reply has ended it. */
function turnStart(entries: readonly AgentEntry[] | null, running: boolean): number | null {
  if (!running || !entries) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type === "user") return e.sentMs != null && !e.doneMs ? e.sentMs : null;
  }
  return null;
}

function TurnTime({ since }: { since: number }) {
  const tx = useTx();
  const now = useNow(1000);
  return (
    <span className={styles.statusTime} {...tooltipAttrs(tx("Time working"))}>
      {shortDuration(now - since)}
    </span>
  );
}

/** The session's context window and usage limits; its popover has the breakdown, cost and Compact. */
function StatusMeter({ task, onOpenMemory }: { task: AgentTask; onOpenMemory?: () => void }) {
  const show = useAgentSettings();
  const busy = isBusy(task.status);
  const now = useNow(60_000);
  const usage = show.showContextUsage ? task.usage : null;
  const reported = useAgents((s) => s.limits.get(task.provider));
  const limits = show.showUsageLimits ? (reported ?? []) : [];
  const cost = show.showCost ? (task.usage?.cost ?? null) : null;
  const turnTokens = show.showContextUsage && !busy ? (task.stats?.tokens ?? null) : null;
  if (!usage && limits.length === 0 && !cost && !turnTokens) return null;
  return (
    <span className={styles.statusMeter} data-status-meter="">
      <ContextMeter
        key={task.id}
        task={task}
        usage={usage}
        limits={limits}
        cost={cost}
        turnTokens={turnTokens}
        now={now}
        onOpenMemory={onOpenMemory}
      />
    </span>
  );
}

/**
 * The task's agent, checkout and what it has done so far, under the composer: the one place that
 * shows the turn's time and the context used. It degrades by priority instead of clipping text: the
 * provider shows its icon alone and the changes their count, then the local branch (the IDE shows it
 * elsewhere) and the model leave and Worktree becomes an icon; the changes keep both counts,
 * abbreviated. Whole items give way; the only text that shortens is the branch name, with an
 * ellipsis. Tooltips keep the full text.
 */
export function SessionStatus({
  task,
  head,
  changes,
  commits,
  entries,
  effortAnnouncement,
  onOpenChanges,
  onOpenMemory,
}: {
  task: AgentTask;
  head: string | null;
  changes: AgentChange[] | null;
  commits: readonly AgentCommit[];
  entries: readonly AgentEntry[] | null;
  effortAnnouncement: string | null;
  onOpenChanges: () => void;
  onOpenMemory?: () => void;
}) {
  const tx = useTx();
  const { showWorkTime } = useAgentSettings();
  const icon = useAgents((s) => agentIcon(task.provider, s.providers));
  const agentName = useAgents((s) => s.providers.find((p) => p.id === task.provider)?.name ?? task.provider);
  const project = useProject((s) => s.project);
  const projectRoot = task.projectRoot ?? project?.root ?? null;
  const projectName = project?.workspace && projectRoot ? basename(projectRoot) : project?.name;
  const local = task.isolation !== "worktree";
  const busy = isBusy(task.status);
  const rawBranch = local ? head : branchLabel(task.branch) || null;
  const [checkedOut, setCheckedOut] = useState<{ taskId: string; raw: string | null; branch: string } | null>(null);
  const branch =
    checkedOut && checkedOut.taskId === task.id && checkedOut.raw === rawBranch ? checkedOut.branch : rawBranch;
  const [branchesState, setBranchesState] = useState<{ repo: string | null; list: Branch[] }>({
    repo: project?.workspace ? projectRoot : null,
    list: [],
  });
  const loadBranchesSeq = useRef(0);
  const currentRepo = project?.workspace ? projectRoot : null;
  useEffect(() => {
    loadBranchesSeq.current += 1;
  }, [currentRepo]);
  const branches = branchesState.repo === currentRepo ? branchesState.list : [];
  const loadBranches = useCallback(() => {
    if (typeof commands.vcsBranches !== "function") return;
    const seq = ++loadBranchesSeq.current;
    const repo = currentRepo;
    void call(commands.vcsBranches(repo))
      .then((list) => {
        if (loadBranchesSeq.current === seq) setBranchesState({ repo, list });
      })
      .catch(() => undefined);
  }, [currentRepo]);
  const running = task.status === "running" || task.status === "starting";
  const since = useMemo(() => (showWorkTime ? turnStart(entries, running) : null), [entries, running, showWorkTime]);
  const pickedModel = task.status !== "archived" && task.config.some((o) => o.category === "model");
  const added = changes?.reduce((n, c) => n + c.added, 0) ?? 0;
  const removed = changes?.reduce((n, c) => n + c.removed, 0) ?? 0;
  const filesLabel = changes?.length
    ? tx(changes.length === 1 ? "1 changed file" : "{count} changed files").replace("{count}", String(changes.length))
    : "";
  const changesTitle = [filesLabel, added > 0 ? `+${added}` : "", removed > 0 ? `−${removed}` : ""]
    .filter(Boolean)
    .join(" ");
  const commitsLabel = tx(commits.length === 1 ? "1 commit" : "{count} commits").replace(
    "{count}",
    String(commits.length),
  );
  // Failed and usage-limited tasks say so in their recovery card above the composer.
  const showState = task.status !== "ready" && task.status !== "failed" && task.status !== "limited";
  return (
    <div
      className={styles.statusBar}
      onContextMenu={(e) => {
        e.preventDefault();
        showContextMenu(e, taskMenu([task]));
      }}
    >
      {/* Where the task works, in one quiet line like the new-task page: project (in a workspace), branch, worktree. */}
      <span className={styles.where} title={task.cwd}>
        {/* Which agent runs the task: with several tasks side by side, this tells their answers apart. */}
        <span className={clsx(styles.fact, styles.factFixed)} title={agentName}>
          <Icon name={icon} size={13} />
          <span className={clsx(styles.factText, styles.providerName)}>{agentName}</span>
        </span>
        {project?.workspace && projectName && (
          <span className={clsx(styles.fact, styles.factFixed, styles.projectFact)} title={projectName}>
            <Icon name="folder" size={13} />
            <span className={styles.factText}>{projectName}</span>
          </span>
        )}
        {branch && (
          // A local task's branch is the project's; both local and worktree sessions can switch branches when idle.
          <span className={clsx(styles.fact, styles.branchFact, local && styles.shownElsewhere)}>
            <AgentBranchPicker
              mode="checkout"
              branches={branches}
              value={branch}
              repo={local ? (project?.workspace ? projectRoot : null) : null}
              taskId={local ? undefined : task.id}
              disabled={busy || task.status === "archived"}
              title={
                busy
                  ? tx("Stop the current turn to switch branches")
                  : local
                    ? tx`Branch: ${branch}`
                    : tx`Worktree branch: ${branch}`
              }
              onOpen={loadBranches}
              onCheckedOut={(next) => setCheckedOut({ taskId: task.id, raw: rawBranch, branch: next })}
            />
          </span>
        )}
        {!local && (
          <button
            type="button"
            className={styles.worktreeChip}
            aria-label={tx("Worktree")}
            title={tx`Worktree: ${task.cwd} (click to copy path)`}
            onClick={() => {
              void navigator.clipboard?.writeText(task.cwd);
              notifications().notify({ level: "info", title: tx("Copied worktree path"), body: task.cwd });
            }}
          >
            <Icon name="layers" size={12} className={styles.worktreeIcon} />
            <span className={styles.worktreeText}>
              <T>Worktree</T>
            </span>
          </button>
        )}
        {task.model && !pickedModel && (
          <span className={clsx(styles.fact, styles.factFixed, styles.factOptional)}>{task.model}</span>
        )}
        {!!task.stats?.compressions && (
          <span
            className={clsx(styles.fact, styles.factFixed, styles.factOptional)}
            title={tx("The agent compressed the conversation to fit its context")}
          >
            {tx("compressed ×{count}").replace("{count}", String(task.stats.compressions))}
          </span>
        )}
      </span>
      {/* Ready is the usual state: only the others are worth a word, and the composer shows a running or waiting task. */}
      {showState && (
        <span className={clsx(styles.state, styles.shownElsewhere)}>
          <T>{statusLabel(task.status)}</T>
        </span>
      )}
      <span className={styles.state} role="status" aria-live="polite" aria-atomic="true">
        {effortAnnouncement ? tx("Effort: {level}").replace("{level}", effortAnnouncement) : ""}
      </span>
      {/* What changed, then the context and the turn's time, then the terminal: whole items that never shrink. */}
      <span className={styles.statusEnd}>
        {!!changes?.length && (
          <button
            type="button"
            className={styles.statusChip}
            aria-label={changesTitle}
            {...tooltipAttrs(changesTitle)}
            onClick={onOpenChanges}
          >
            <Icon name="edit" size={12} />
            <span className={styles.statusChipLabel}>{filesLabel}</span>
            <span className={styles.statusChipCount} aria-hidden>
              {changes.length}
            </span>
            {added > 0 && <LineCount sign="+" n={added} className={styles.added} />}
            {removed > 0 && <LineCount sign="−" n={removed} className={styles.removed} />}
          </button>
        )}
        {!!commits.length && (
          <button
            type="button"
            className={styles.statusChip}
            aria-label={commitsLabel}
            {...tooltipAttrs(commitsLabel)}
            onClick={onOpenChanges}
          >
            <Icon name="commit" size={12} />
            <span className={styles.statusChipLabel}>{commitsLabel}</span>
            <span className={styles.statusChipCount} aria-hidden>
              {commits.length}
            </span>
          </button>
        )}
        <StatusMeter task={task} onOpenMemory={onOpenMemory} />
        {since != null && <TurnTime since={since} />}
        {hasTaskTerminal(task, projectRoot) && <StatusActions task={task} />}
      </span>
    </div>
  );
}
