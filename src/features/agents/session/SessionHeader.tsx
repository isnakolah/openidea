/**
 * Compact session header at the top of a conversation: agent identity, workspace/branch/worktree,
 * PR & Resources popovers, the context used and the turn's time, and terminal shortcut. Keeps
 * environment metadata out of the composer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentEntry, AgentTask, Branch } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { call, commands } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { Icon, IconButton, showContextMenu, T, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import clsx from "clsx";
import { AgentBranchPicker } from "../AgentBranchPicker";
import styles from "../Session.module.css";
import { SessionAssets } from "../SessionAssets";
import { useAgentSettings } from "../agentSettings";
import { branchLabel, hasTaskTerminal, isBusy } from "../model";
import { agentIcon, useAgents } from "../store";
import { taskMenu } from "../taskActions";
import { ContextMeter } from "./ContextMeter";
import { useNow } from "./shared";
import { workOf } from "../sessions/sessionsModel";
import { useWorkStatus } from "../sessions/sessionsState";

/** `2540` → `2.5k`, `12400` → `12k`: a count that keeps its size in a narrow row. */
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

export function SessionHeader({
  task,
  entries,
  head,
  onFocusComposer,
  onOpenMemory,
}: {
  task: AgentTask;
  entries: readonly AgentEntry[] | null;
  head: string | null;
  onFocusComposer: () => void;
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
  // The work this session hasn't landed ("Not merged"), where the Worktree chip used to be.
  const workStatus = useWorkStatus(local ? null : task.id);
  const work = local ? null : workOf(task, workStatus);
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
  return (
    <div
      className={styles.sessionHeader}
      data-testid="session-header"
      onContextMenu={(e) => {
        e.preventDefault();
        showContextMenu(e, taskMenu([task]));
      }}
    >
      <div className={styles.sessionHeaderLeft} title={task.cwd}>
        <span className={styles.fact} title={agentName}>
          <Icon name={icon} size={13} />
          <span className={clsx(styles.factText, styles.providerName)}>{agentName}</span>
        </span>
        {project?.workspace && projectName && (
          <span className={clsx(styles.fact, styles.projectFact)} title={projectName}>
            <Icon name="folder" size={13} />
            <span className={styles.factText}>{projectName}</span>
          </span>
        )}
        {branch && (
          <span className={clsx(styles.fact, local && styles.shownElsewhere)}>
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
            className={clsx(styles.worktreeChip, work && styles[`work_${work.tone}`])}
            aria-label={work ? tx(work.label) : tx("Worktree")}
            title={tx`Worktree: ${task.cwd} (click to copy path)`}
            onClick={() => {
              void navigator.clipboard?.writeText(task.cwd);
              notifications().notify({ level: "info", title: tx("Copied worktree path"), body: task.cwd });
            }}
          >
            <Icon name="layers" size={12} className={styles.worktreeIcon} />
            <span className={styles.worktreeText}>{work ? tx(work.label) : <T>Worktree</T>}</span>
          </button>
        )}
        {task.model && !pickedModel && <span className={styles.fact}>{task.model}</span>}
        {!!task.stats?.compressions && (
          <span className={styles.fact} title={tx("The agent compressed the conversation to fit its context")}>
            {tx("compressed ×{count}").replace("{count}", String(task.stats.compressions))}
          </span>
        )}
      </div>

      <div className={styles.sessionHeaderRight}>
        <StatusMeter task={task} onOpenMemory={onOpenMemory} />
        {since != null && <TurnTime since={since} />}
        <SessionAssets
          task={task}
          entries={entries}
          head={head}
          placement="bottom-end"
          onFocusComposer={onFocusComposer}
        />
        {hasTaskTerminal(task, projectRoot) && (
          <IconButton
            size="small"
            icon="terminal"
            title="Terminal"
            onClick={() => void executeAction("terminal.openAt", task.cwd)}
          />
        )}
      </div>
    </div>
  );
}
