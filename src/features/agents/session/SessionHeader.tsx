/**
 * Compact session header at the top of a conversation: agent identity, workspace/branch/worktree,
 * PR & Resources popovers, the context used and the turn's time, and terminal shortcut. Keeps
 * environment metadata out of the composer.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { AgentEntry, AgentTask, Branch } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { call, commands } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { Icon, IconButton, showContextMenu, T, tooltipAttrs } from "@/ui";
import { editorService, notifications, SessionHeaderItems } from "@/workbench/contributions";
import clsx from "clsx";
import { AgentBranchPicker } from "../AgentBranchPicker";
import { attemptDisplayLabel, collectBatchTasks } from "../compareModel";
import obsStyles from "../Observability.module.css";
import { summarizeEntriesUsage, type ObservabilityFacet } from "../observabilityModel";
import styles from "../Session.module.css";
import { SessionAssets } from "../SessionAssets";
import { useAgentSettings } from "@/platform/agentSettings";
import { branchLabel, hasTaskTerminal, isBusy, sessionKey } from "../model";
import { canPause, setPaused, stepTask, usePause } from "../pause";
import { toggleTrailView, useTrailView } from "../trailView";
import { agentIcon, openComparison, openTask, useAgents } from "../store";
import { taskMenu } from "../taskActions";
import { ContextMeter } from "./ContextMeter";
import { useNow } from "./shared";
import { workOf } from "../sessions/sessionsModel";
import { useWorkStatus } from "../sessions/sessionsState";
import { useAwaiting } from "../sessions/attention";
import { actsInWorktree, useShowsCheckout } from "../retarget";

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
function StatusMeter({
  task,
  onOpenMemory,
  onOpenUsageFacet,
}: {
  task: AgentTask;
  onOpenMemory?: (button: RefObject<HTMLButtonElement | null>) => void;
  onOpenUsageFacet?: (facet: ObservabilityFacet) => void;
}) {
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
        onOpenUsageFacet={onOpenUsageFacet}
      />
    </span>
  );
}

/**
 * Which tools a Claude Code session works with, fixed for its life: the IDE's only (its edits and
 * commands show in the IDE), or Claude Code's own (an imported, forked or automated session, one
 * started before worktree tasks worked through the IDE, or the setting turned off).
 */
function ToolProfileFact({ task }: { task: AgentTask }) {
  const tx = useTx();
  const claude = useAgents((s) => {
    const provider = s.providers.find((p) => p.id === task.provider);
    return task.provider === "claude" || provider?.base === "claude";
  });
  if (task.toolProfile === "workbench")
    return (
      <span
        className={styles.fact}
        data-testid="tool-profile"
        {...tooltipAttrs(tx("Claude Code edits files and runs commands only through the IDE's tools"))}
      >
        <Icon name="lock" size={12} />
        <span className={styles.factText}>
          <T>Edits and commands: IDE only</T>
        </span>
      </span>
    );
  if (!claude) return null;
  return (
    <span
      className={styles.fact}
      data-testid="tool-profile"
      {...tooltipAttrs(tx("Claude Code edits files and runs commands with its own tools"))}
    >
      <Icon name="unlock" size={12} />
      <span className={styles.factText}>
        <T>Own tools</T>
      </span>
    </span>
  );
}

/**
 * Pause and Step for a session that works through the IDE: Pause while it works; once paused,
 * what waits ("Paused before: …"), Step and Resume.
 */
function PauseControls({ task }: { task: AgentTask }) {
  const tx = useTx();
  const state = usePause((s) => s.states.get(task.id));
  if (!canPause(task)) return null;
  if (!state?.paused) {
    if (!isBusy(task.status)) return null;
    return (
      <IconButton
        size="small"
        icon="pause"
        title={tx("Pause Agent")}
        data-testid="session-pause"
        onClick={() => void setPaused(task.id, true)}
      />
    );
  }
  const held = state.held;
  return (
    <>
      <span
        className={styles.fact}
        data-testid="session-paused"
        role="status"
        {...tooltipAttrs(held ? tx`Paused before: ${held.title}` : tx("The next edit or command waits"))}
      >
        <Icon name="pause" size={12} />
        <span className={styles.factText}>{held ? tx`Paused before: ${held.title}` : tx("Paused")}</span>
      </span>
      <IconButton size="small" icon="step-over" title={tx("Step Agent")} onClick={() => void stepTask(task.id)} />
      <IconButton
        size="small"
        icon="resume"
        title={tx("Resume Agent")}
        onClick={() => void setPaused(task.id, false)}
      />
    </>
  );
}

/**
 * Where a session that works through the IDE in a worktree works: the worktree's name when this
 * window shows it (its tools act there), else Show Here, which moves the window onto it.
 */
function WorktreePlace({ task }: { task: AgentTask }) {
  const tx = useTx();
  const shown = useShowsCheckout(task);
  if (!actsInWorktree(task)) return null;
  const name = basename(task.cwd);
  const branch = branchLabel(task.branch) || name;
  if (shown)
    return (
      <span
        className={clsx(styles.fact, styles.factFixed)}
        data-testid="session-worktree-place"
        {...tooltipAttrs(tx`Edits, runs and the commit act on worktree ${name} (${branch}), shown in this window`)}
      >
        <Icon name="layers" size={12} />
        <span className={styles.factText}>{name}</span>
      </span>
    );
  return (
    <button
      type="button"
      className={clsx(styles.worktreeChip, styles.work_orange)}
      data-testid="session-worktree-place"
      aria-label={tx`Show worktree ${name} here`}
      {...tooltipAttrs(
        tx`Claude works in worktree ${name} (${branch}). Move this window there to watch its edits, runs and commit.`,
      )}
      onClick={() => void executeAction("agents.retargetWindow", task.id)}
    >
      <Icon name="layers" size={12} />
      <span className={styles.worktreeText}>
        <T>Show Here</T>
      </span>
    </button>
  );
}

/**
 * The session waits on a commit or a push it prepared. A prepared commit opens the Commit window,
 * where the user presses Commit; a prepared push is in the Push dialog, which is already open.
 */
function AwaitingFact({ task }: { task: AgentTask }) {
  const tx = useTx();
  const awaits = useAwaiting(task.id);
  if (!awaits) return null;
  if (awaits === "commit")
    return (
      <button
        type="button"
        className={clsx(styles.worktreeChip, styles.work_orange)}
        data-testid="session-awaiting"
        aria-label={tx("Needs you: Commit")}
        {...tooltipAttrs(tx("Waiting for you · press Commit in the Commit window"))}
        onClick={() => void executeAction("vcs.commit")}
      >
        <Icon name="warning" size={12} />
        <span className={styles.worktreeText}>
          <T>Needs you: Commit</T>
        </span>
      </button>
    );
  return (
    <span
      className={clsx(styles.fact, styles.factFixed, styles.work_orange)}
      data-testid="session-awaiting"
      role="status"
      {...tooltipAttrs(tx("Waiting for you · press Push in the Push dialog"))}
    >
      <Icon name="warning" size={12} />
      <span className={styles.factText}>
        <T>Needs you: Push</T>
      </span>
    </span>
  );
}

export function SessionHeader({
  task,
  entries,
  entriesRevision,
  head,
  usageOpen = false,
  onToggleUsage,
  onOpenUsageFacet,
  onFocusComposer,
  onOpenMemory,
}: {
  task: AgentTask;
  entries: readonly AgentEntry[] | null;
  /** Bumped when `entries` was grown in place. */
  entriesRevision: number;
  head: string | null;
  usageOpen?: boolean;
  onToggleUsage?: () => void;
  onOpenUsageFacet?: (facet: ObservabilityFacet) => void;
  onFocusComposer: () => void;
  /** Opens the session's memory picker below the meter's button. */
  onOpenMemory?: (button: RefObject<HTMLButtonElement | null>) => void;
}) {
  const usageSummary = useMemo(
    () => summarizeEntriesUsage(entries),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `entriesRevision` marks in-place appends
    [entries, entriesRevision],
  );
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
  const [checkedOut, setCheckedOut] = useState<{
    taskId: string;
    raw: string | null;
    branch: string;
  } | null>(null);
  const branch =
    checkedOut && checkedOut.taskId === task.id && checkedOut.raw === rawBranch ? checkedOut.branch : rawBranch;
  const [branchesState, setBranchesState] = useState<{
    repo: string | null;
    list: Branch[];
  }>({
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
  const tasksMap = useAgents((s) => s.tasks);
  const batchGroup = useMemo(
    () => (task.batch ? collectBatchTasks(tasksMap.values(), task.batch.id) : null),
    [task.batch, tasksMap],
  );
  const pickedModel = task.status !== "archived" && task.config.some((o) => o.category === "model");
  const trail = useTrailView((s) => s.trail);
  return (
    <>
      <div
        className={styles.sessionHeader}
        data-testid="session-header"
        onContextMenu={(e) => {
          e.preventDefault();
          showContextMenu(e, taskMenu([task]));
        }}
      >
        <div className={styles.sessionHeaderLeft} title={task.cwd}>
          <SessionHeaderItems task={task} placement="start" />
          <span className={styles.fact} title={agentName}>
            <Icon name={icon} size={13} />
            <span className={clsx(styles.factText, styles.providerName)}>{agentName}</span>
          </span>
          <ToolProfileFact task={task} />
          <WorktreePlace task={task} />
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
                onCheckedOut={(next) =>
                  setCheckedOut({
                    taskId: task.id,
                    raw: rawBranch,
                    branch: next,
                  })
                }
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
                notifications().notify({
                  level: "info",
                  title: tx("Copied worktree path"),
                  body: task.cwd,
                });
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
          <SessionHeaderItems task={task} />
        </div>

        <div className={styles.sessionHeaderRight}>
          {task.swarm?.member === "coordinator" && (
            <IconButton
              size="small"
              icon="swarm"
              title="Open Swarm"
              onClick={() => void executeAction("agents.openSwarm", task.swarm?.swarmId)}
            />
          )}
          <AwaitingFact task={task} />
          <PauseControls task={task} />
          <StatusMeter task={task} onOpenMemory={onOpenMemory} onOpenUsageFacet={onOpenUsageFacet} />
          {since != null && <TurnTime since={since} />}
          {task.batch && batchGroup && (batchGroup.attempts.length > 1 || batchGroup.judge) && (
            <>
              <button
                type="button"
                className={styles.statusChip}
                title={tx("Open Model Comparison")}
                onClick={() => openComparison(task.batch!.id)}
              >
                <Icon name="scale" size={12} />
                <span>{tx`Compare (${batchGroup.attempts.length})`}</span>
              </button>
              {batchGroup.attempts.map((sibling, idx) => (
                <button
                  key={sibling.id}
                  type="button"
                  className={styles.statusChip}
                  aria-current={sibling.id === task.id ? "true" : undefined}
                  title={attemptDisplayLabel(sibling, idx)}
                  onClick={(e) => {
                    if (sibling.id === task.id) return;
                    if (e.altKey || e.metaKey || e.ctrlKey) {
                      void editorService().openInput(
                        {
                          kind: "agent-session",
                          key: sessionKey(sibling.id),
                          data: { task: sibling.id, title: sibling.title },
                        },
                        { side: true, focus: true },
                      );
                    } else {
                      openTask(sibling.id);
                    }
                  }}
                >
                  <span>{`#${idx + 1}`}</span>
                </button>
              ))}
            </>
          )}
          <SessionAssets
            task={task}
            entries={entries}
            entriesRevision={entriesRevision}
            head={head}
            placement="bottom-end"
            onFocusComposer={onFocusComposer}
          />
          {onToggleUsage && (
            <button
              type="button"
              className={clsx(obsStyles.usagePill, usageOpen && obsStyles.usagePillActive)}
              aria-pressed={usageOpen}
              aria-label={tx("Show Agent Session Usage")}
              title={tx("Inspect MCP, tool, skill, memory, and plugin usage for this session")}
              data-testid="session-usage-toggle"
              onClick={onToggleUsage}
            >
              <Icon name="toolwindow-profiler" size={12} />
              <span>
                <T>Session Usage</T>
              </span>
              {usageSummary.totalCalls > 0 && (
                <span className={obsStyles.usagePillCount}>{usageSummary.totalCalls}</span>
              )}
            </button>
          )}
          <IconButton
            size="small"
            icon="list"
            title={trail ? tx("Show Conversation") : tx("Show Trail")}
            aria-pressed={trail}
            data-testid="session-trail-toggle"
            onClick={toggleTrailView}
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
      <SessionHeaderItems task={task} placement="below" />
    </>
  );
}
