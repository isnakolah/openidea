import type {
  AgentBackgroundTask,
  AgentChange,
  AgentCommand,
  AgentCommit,
  AgentConfigOption,
  AgentEntry,
  AgentQueued,
  AgentTask,
  SendKey,
  SessionSchedule_Serialize as SessionSchedule,
} from "@/bindings";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { isMacHost } from "@/platform/keymap";
import { isErrorKind } from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import {
  Button,
  Icon,
  IconButton,
  ProgressBar,
  SegmentedControl,
  Select,
  T,
  fileIconName,
  type IconName,
  type MenuItem,
  type SelectOption,
} from "@/ui";
import { notifications, useAgentSideAsks, useBrowserActivity, usePaneShown } from "@/workbench/contributions";
import clsx from "clsx";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Composer } from "../Composer";
import { ComposerConfigPickers } from "../ConfigPickers";
import { HermesProfilePicker } from "../HermesProfilePicker";
import { McpPicker } from "../McpPicker";
import { MemoryPicker } from "../MemoryPicker";
import { summarizeEntriesUsage } from "../observabilityModel";
import type { PickerAnchor } from "../SessionPicker";
import { SkillsPicker } from "../SkillsPicker";
import styles from "../Session.module.css";
import { PlanProgress, PlanSteps } from "./PlanSteps";
import autoStyles from "../Automations.module.css";
import { SubmitButton } from "../SubmitButton";
import { useAgentSettings } from "@/platform/agentSettings";
import {
  defaultAutomationsBackend,
  formatLoopInterval,
  formatShortTimestamp,
  openAutomationDialog,
  parseScheduleSlashCommand,
  refreshAutomations,
  useAutomations,
  useAutomationsSync,
} from "../automationsModel";
import {
  canSend,
  emptyDraft,
  isPerModelOption,
  queuedPromptText,
  retryParts,
  type ComposerDraft,
} from "../composerModel";
import { formatDuration, formatSentAt } from "../conversation";
import { useEffortFocus } from "../effortFocus";
import { useAgentErrorText } from "../loginHint";
import {
  age,
  canForkTask,
  interruptionBannerText,
  isBusy,
  isInterrupted,
  isWaitingForNetwork,
  providerIcon,
} from "../model";
import {
  alwaysAllowScope,
  asksInCard,
  permissionDetails,
  permissionOption,
  trayOptions,
  type PermissionEntry,
} from "../permission";
import {
  cancelQueuedEdit,
  clearQueuedEdit,
  dismissInterruptedTask,
  stopTask,
  editQueued,
  refreshTaskModels,
  replySettings,
  promptOf,
  NO_COMMANDS,
  draftConfig,
  openTask,
  refreshModelsForProvider,
  removeQueued,
  respond,
  resumeTask,
  retrySubmittedDraft,
  sendMessage,
  sendQueuedNow,
  setTaskConfig,
  setTaskMcpOverrides,
  setTaskMemoryOverrides,
  setTaskRecoveryWindow,
  setTaskSkillOverrides,
  stopBackgroundTask,
  submittedDraft,
  updateComposer,
  useAgentCommands,
  useAgents,
} from "../store";
import { acceptTaskFile, openChangeDiff, rollbackTaskFile } from "./ChangesTab";
import { shortDuration } from "./SessionHeader";
import { Elapsed } from "./WorkingRow";
import { providerName, shortTitle, useNow, type UserEntry } from "./shared";
import { useSwarmMentions } from "../swarmMentions";
import { WorkingSubagents } from "./toolEntries";
import { openSessions, useWorkStatus } from "../sessions/sessionsState";
import { MergeBackCard } from "../sessions/MergeBack";
import { useQueuedAsks } from "../askBox/enqueue";
import { QueuedAskRow } from "../askBox/QueuedAsk";
import { SideQuestions } from "../sideQuestion/SideQuestions";
import { askBtw, canAskAside, parseBtw, useTaskSideQuestions } from "../sideQuestion/store";
import { SideAsk } from "./SideAsk";
import { worksElsewhere } from "../sessionArrival";

const STOP_PENDING_MAX_MS = 10_000;
/** Ignore stray clicks on the button that replaces Stop right after cancellation lands. */
const STOP_LANDED_CLICK_GUARD_MS = 500;

type StopPhase = "pending" | "timedOut" | "landed" | null;

function useStopPhase(taskId: string, canStop: boolean) {
  const [phase, setPhase] = useState<{ taskId: string; value: StopPhase }>({
    taskId,
    value: null,
  });
  const stopPhase = phase.taskId === taskId ? phase.value : null;
  if ((stopPhase === "pending" || stopPhase === "timedOut") && !canStop) {
    setPhase({ taskId, value: "landed" });
  } else if (stopPhase === "landed" && canStop) {
    setPhase({ taskId, value: null });
  }
  const setStopPhase = (value: StopPhase) => setPhase({ taskId, value });

  useEffect(() => {
    if (stopPhase === "pending") {
      const timer = window.setTimeout(
        () => setPhase((p) => (p.taskId === taskId && p.value === "pending" ? { taskId, value: "timedOut" } : p)),
        STOP_PENDING_MAX_MS,
      );
      return () => window.clearTimeout(timer);
    }
    if (stopPhase === "landed") {
      const timer = window.setTimeout(
        () => setPhase((p) => (p.taskId === taskId && p.value === "landed" ? { taskId, value: null } : p)),
        STOP_LANDED_CLICK_GUARD_MS,
      );
      return () => window.clearTimeout(timer);
    }
  }, [taskId, stopPhase]);

  return [stopPhase, setStopPhase] as const;
}

/** Tracks whether the alternate-send modifier (⌘/Ctrl in Enter mode, or ⌘⇧/Ctrl+Shift in Mod+Enter mode) is held. */
function useAlternateModifier(active: boolean, sendWith: SendKey): boolean {
  const [held, setHeld] = useState(false);
  const [prevActive, setPrevActive] = useState(active);
  if (prevActive !== active) {
    setPrevActive(active);
    if (!active && held) setHeld(false);
  }
  useEffect(() => {
    if (!active) return;
    const matches = (e: KeyboardEvent) => {
      const mod = isMacHost() ? e.metaKey : e.ctrlKey;
      return sendWith === "enter" ? mod : mod && e.shiftKey;
    };
    const onKey = (e: KeyboardEvent) => setHeld(matches(e));
    const reset = () => setHeld(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", reset);
    };
  }, [active, sendWith]);
  return active && held;
}

const SESSION_WINDOW_OPTIONS: readonly SelectOption<string>[] = [
  { value: "default", label: "Default window" },
  { value: "0", label: "Off (ask)" },
  { value: "15", label: "15m window" },
  { value: "60", label: "1h window" },
  { value: "240", label: "4h window" },
  { value: "1440", label: "24h window" },
];

function RecoveryWindowPicker({ task }: { task: AgentTask }) {
  const tx = useTx();
  const value = task.recoveryWindowMins == null ? "default" : String(task.recoveryWindowMins);
  return (
    <Select
      variant="chip"
      aria-label={tx("Session recovery window")}
      title="Auto-retry window on network drop"
      value={value}
      options={SESSION_WINDOW_OPTIONS}
      onChange={(next) => {
        const mins = next === "default" ? null : Number(next);
        void setTaskRecoveryWindow(task.id, mins).catch((e: unknown) =>
          notifications().notify({
            level: "error",
            title: tx("Couldn't change the setting"),
            body: String(e),
          }),
        );
      }}
    />
  );
}

const RETRY_WINDOW_MINS: Record<string, number> = {
  off: 0,
  "15m": 15,
  "1h": 60,
  "4h": 240,
  "24h": 1440,
};

type RecoveryTone = "warning" | "danger";

/**
 * What stopped the task and how to go on, in one card shape for every cause: what happened and
 * when, one line of detail, what is safe, then one primary action and the others.
 */
function RecoveryCard({
  tone = "warning",
  icon,
  title,
  meta,
  detail,
  detailTitle,
  safety,
  progress,
  progressLabel,
  actions,
}: {
  tone?: RecoveryTone;
  icon: IconName;
  title: string;
  meta?: string | null;
  detail?: string | null;
  detailTitle?: string;
  safety?: string | null;
  progress?: number | null;
  progressLabel?: string;
  actions: ReactNode;
}) {
  return (
    <div
      className={clsx(styles.banner, styles.recovery, tone === "danger" && styles.recoveryDanger)}
      role={tone === "danger" ? "alert" : "status"}
    >
      <div className={styles.recoveryHead}>
        <Icon name={icon} size={14} className={styles.bannerIcon} />
        <span className={styles.recoveryTitle}>{title}</span>
        {meta && <span className={styles.bannerMeta}>{meta}</span>}
      </div>
      {progress != null && (
        <ProgressBar value={progress} className={styles.recoveryProgress} aria-label={progressLabel} />
      )}
      {detail && (
        <span className={styles.recoveryDetail} title={detailTitle ?? detail}>
          {detail}
        </span>
      )}
      {safety && (
        <span className={styles.recoverySafety}>
          <Icon name="check" size={12} />
          {safety}
        </span>
      )}
      <div className={styles.bannerActions}>{actions}</div>
    </div>
  );
}

/** "3 changed files are kept": what a recovery can't lose, when the task has changes. */
function useSafetyLine(task: AgentTask, changes: readonly AgentChange[] | null): string | null {
  const tx = useTx();
  const count = changes?.length ?? 0;
  if (!count) return null;
  if (task.isolation === "worktree")
    return count === 1
      ? tx("1 changed file is kept in the worktree")
      : tx("{count} changed files are kept in the worktree").replace("{count}", String(count));
  return count === 1
    ? tx("1 changed file is kept")
    : tx("{count} changed files are kept").replace("{count}", String(count));
}

const notifyResumeError = (e: unknown) =>
  notifications().notify({
    level: "error",
    title: tx("Couldn't resume agent tasks"),
    body: String(e),
  });

function InterruptedCard({ task, safety }: { task: AgentTask; safety: string | null }) {
  const tx = useTx();
  const [resuming, setResuming] = useState(false);
  const intr = task.interrupted!;
  return (
    <RecoveryCard
      icon="pause"
      title={tx(interruptionBannerText(intr.reason, intr.wasWaitingForInput))}
      meta={intr.atMs ? age(intr.atMs) : null}
      safety={safety}
      actions={
        <>
          <Button
            size="small"
            variant="primary"
            icon="agent-resume"
            disabled={resuming}
            onClick={() => {
              setResuming(true);
              void resumeTask(task.id)
                .catch(notifyResumeError)
                .finally(() => setResuming(false));
            }}
          >
            {intr.reason === "cursorCapacity" ? <T>Retry</T> : <T>Resume</T>}
          </Button>
          {intr.reason !== "cursorCapacity" && <RecoveryWindowPicker task={task} />}
          <Button size="small" variant="ghost" onClick={() => void dismissInterruptedTask(task.id).catch(() => {})}>
            <T>Dismiss</T>
          </Button>
        </>
      }
    />
  );
}

function WaitingForNetworkCard({ task }: { task: AgentTask }) {
  const tx = useTx();
  const now = useNow(1000);
  const { networkRetryWindow } = useAgentSettings();
  const retry = task.retry!;
  const { wait } = retryParts(retry, now);
  const left = Math.max(0, (retry.deadlineMs ?? now) - now);
  const remaining = formatDuration(left);
  const windowMs = (task.recoveryWindowMins ?? RETRY_WINDOW_MINS[networkRetryWindow] ?? 60) * 60_000;
  return (
    <RecoveryCard
      icon="clock"
      title={tx("Connection lost")}
      meta={wait > 0 ? tx`retrying in ${wait}s` : tx("checking connectivity")}
      progress={windowMs > 0 ? Math.min(1, left / windowMs) : null}
      progressLabel={tx("Automatic retry window")}
      detail={tx`Automatic retries stop in ${remaining}. The turn continues where it left off.`}
      detailTitle={retry.error ?? undefined}
      actions={
        <>
          <Button
            size="small"
            variant="primary"
            icon="agent-resume"
            onClick={() => void resumeTask(task.id).catch(notifyResumeError)}
          >
            <T>Retry Now</T>
          </Button>
          <Button size="small" icon="stop" onClick={() => void stopTask(task.id).catch(() => {})}>
            <T>Stop</T>
          </Button>
          <RecoveryWindowPicker task={task} />
        </>
      }
    />
  );
}

/** Sends the turn's message again, as the error entry's Retry does. */
function useRetryLastMessage(task: AgentTask, entries: AgentEntry[] | null) {
  const [retrying, setRetrying] = useState(false);
  const lastUser = entries?.findLast((e): e is UserEntry => e.type === "user" && !e.steered && !e.recovery);
  const retry = lastUser
    ? () => {
        setRetrying(true);
        const draft = submittedDraft(task.id, lastUser.text) ?? {
          text: lastUser.text,
          images: lastUser.images ?? [],
          files: [],
        };
        void retrySubmittedDraft(task.id, draft)
          .catch((e: unknown) =>
            notifications().notify({
              level: "error",
              title: tx("Couldn't retry the message"),
              body: String(e),
            }),
          )
          .finally(() => setRetrying(false));
      }
    : null;
  return { retry, retrying };
}

function FailedCard({
  task,
  entries,
  safety,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  safety: string | null;
}) {
  const tx = useTx();
  const agentName = useAgents((s) => s.providers.find((p) => p.id === task.provider)?.name ?? task.provider);
  const error =
    task.error ?? entries?.findLast((e): e is Extract<AgentEntry, { type: "error" }> => e.type === "error")?.message;
  const errorText = useAgentErrorText(error ?? "");
  const { retry, retrying } = useRetryLastMessage(task, entries);
  const firstLine =
    errorText
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? null;
  return (
    <RecoveryCard
      tone="danger"
      icon="error"
      title={tx`${agentName} stopped with an error`}
      meta={task.updatedMs ? age(task.updatedMs) : null}
      detail={firstLine}
      detailTitle={errorText}
      safety={safety}
      actions={
        <>
          {retry && (
            <Button size="small" variant="primary" icon="refresh" disabled={retrying} onClick={retry}>
              <T>Retry</T>
            </Button>
          )}
          {canForkTask(task) && (
            <Button size="small" icon="branch" onClick={() => void executeAction("agents.forkTask", task.id)}>
              <T>Fork</T>
            </Button>
          )}
        </>
      }
    />
  );
}

function UsageLimitCard({
  task,
  entries,
  safety,
  onSwitchModel,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  safety: string | null;
  onSwitchModel: (() => void) | null;
}) {
  const tx = useTx();
  const now = useNow(60_000);
  const agentName = useAgents((s) => s.providers.find((p) => p.id === task.provider)?.name ?? task.provider);
  const { retry, retrying } = useRetryLastMessage(task, entries);
  const resets = task.resetsMs ?? null;
  const time = resets != null ? formatSentAt(resets, now) : "";
  const wait = resets != null ? shortDuration(resets - now) : "";
  const detail =
    resets == null ? null : resets > now ? tx`Your limit resets at ${time}, in ${wait}.` : tx("Your limit has reset.");
  const canRetry = !!retry && (resets == null || resets <= now);
  return (
    <RecoveryCard
      icon="clock"
      title={tx`${agentName} usage limit reached`}
      detail={detail}
      safety={safety}
      actions={
        <>
          {canRetry && (
            <Button size="small" variant="primary" icon="refresh" disabled={retrying} onClick={retry}>
              <T>Retry</T>
            </Button>
          )}
          {onSwitchModel && (
            <Button size="small" variant={canRetry ? "secondary" : "primary"} onClick={onSwitchModel}>
              <T>Switch Model…</T>
            </Button>
          )}
        </>
      }
    />
  );
}

/**
 * Unified Activity bar attached flush above the composer: priority-ordered live state only
 * (1. pending approval, 2. plan + edits summary with inline drawers, 3. running subagents,
 * background tasks, schedules, and queued messages). Disappears completely when empty.
 */
function ActivityBar({
  task,
  entries,
  changes,
  commits,
  schedules,
  onOpenChanges,
  onOpenSubagent,
  sendQueuedKey,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  changes: AgentChange[] | null;
  commits: readonly AgentCommit[];
  schedules: readonly SessionSchedule[];
  onOpenChanges: () => void;
  onOpenSubagent: (id: string) => void;
  /** The key that sends the oldest queued message from an empty composer, when it does. */
  sendQueuedKey?: string;
}) {
  const tx = useTx();
  const pending = entries?.find((e): e is PermissionEntry => e.type === "permission" && !e.chosen && !asksInCard(e));
  const sideAsk = useAgentSideAsks((s) => s.asks.find((a) => a.taskId === task.id));
  const plan = entries?.findLast((e): e is Extract<AgentEntry, { type: "plan" }> => e.type === "plan");
  const [drawer, setDrawer] = useState<"plan" | "edits" | null>(null);
  const done = plan?.items.filter((i) => i.status === "completed").length ?? 0;
  const planShown = !!plan && plan.items.length > 0 && done < plan.items.length;
  const activeStep = plan?.items.find((i) => i.status === "in_progress")?.content ?? null;

  const changeCount = changes?.length ?? 0;
  const commitCount = commits.length;
  const added = changes?.reduce((n, c) => n + c.added, 0) ?? 0;
  const removed = changes?.reduce((n, c) => n + c.removed, 0) ?? 0;
  const hasEdits = changeCount > 0 || commitCount > 0;

  const workingSubagents = (entries ?? []).some(
    (e) => e.type === "subagent" && (e.status === "running" || e.status === "needsInput"),
  );
  const background = (task.background ?? []).filter((b) => b.kind !== "local_agent");
  const offScreen = useOffScreenBrowsers(task.id);
  const asksAside = useTaskSideQuestions(task.id).length > 0;
  const hasSummaryRow = planShown || hasEdits;
  const hasAnything =
    !!pending ||
    !!sideAsk ||
    asksAside ||
    offScreen.length > 0 ||
    hasSummaryRow ||
    workingSubagents ||
    background.length > 0 ||
    schedules.length > 0 ||
    task.queue.length > 0;

  if (!hasAnything) return null;

  const openDrawer = (drawer === "plan" && planShown) || (drawer === "edits" && changeCount > 0) ? drawer : null;
  const filesLabel =
    changeCount > 0
      ? tx(changeCount === 1 ? "1 changed file" : "{count} changed files").replace("{count}", String(changeCount))
      : "";
  const commitsLabel =
    commitCount > 0
      ? tx(commitCount === 1 ? "1 commit" : "{count} commits").replace("{count}", String(commitCount))
      : "";

  return (
    <div className={styles.activityBar} data-testid="activity-bar">
      {pending && <PendingPermission task={task} entry={pending} />}
      {!pending && sideAsk && <SideAsk key={sideAsk.id} ask={sideAsk} />}
      <SideQuestions task={task} />
      {hasSummaryRow && (
        <div className={styles.activityStrip}>
          <div className={styles.activityStripMain}>
            {planShown && (
              <button
                type="button"
                className={styles.activityChip}
                aria-expanded={openDrawer === "plan"}
                onClick={() => setDrawer((d) => (d === "plan" ? null : "plan"))}
              >
                <Icon
                  name="chevron-right"
                  size={11}
                  className={clsx(styles.activityChevron, openDrawer === "plan" && styles.activityChevronOpen)}
                />
                <PlanProgress done={done} total={plan.items.length} />
                {/* Open, the steps below show the current one: the summary doesn't repeat it. */}
                <span className={styles.activityChipText}>
                  {activeStep && openDrawer !== "plan" ? activeStep : tx("Plan")}
                </span>
                <span className={styles.muted}>{tx`${done} of ${plan.items.length}`}</span>
              </button>
            )}
            {planShown && hasEdits && <span className={styles.activitySep} aria-hidden="true" />}
            {changeCount > 0 && (
              <button
                type="button"
                className={styles.activityChip}
                aria-expanded={openDrawer === "edits"}
                title={filesLabel}
                onClick={() => setDrawer((d) => (d === "edits" ? null : "edits"))}
              >
                <Icon
                  name="chevron-right"
                  size={11}
                  className={clsx(styles.activityChevron, openDrawer === "edits" && styles.activityChevronOpen)}
                />
                <Icon name="edit" size={12} />
                <span className={styles.activityChipText}>{filesLabel}</span>
                {added > 0 && <span className={styles.added}>+{added}</span>}
                {removed > 0 && <span className={styles.removed}>−{removed}</span>}
              </button>
            )}
            {commitCount > 0 && (
              <button type="button" className={styles.activityChip} title={commitsLabel} onClick={onOpenChanges}>
                <Icon name="commit" size={12} />
                <span className={styles.activityChipText}>{commitsLabel}</span>
              </button>
            )}
          </div>
          {hasEdits && (
            <div className={styles.activityStripActions}>
              <button type="button" className={styles.activityAction} onClick={onOpenChanges}>
                <T>Review</T>
              </button>
            </div>
          )}
        </div>
      )}
      {openDrawer === "plan" && plan && (
        <div className={clsx(styles.activityDrawer, styles.planDrawer)}>
          <PlanSteps items={plan.items} />
        </div>
      )}
      {openDrawer === "edits" && changes && changes.length > 0 && (
        <div className={styles.activityDrawer}>
          {changes.map((c) => {
            const rel = c.relPath || c.path;
            const name = basename(rel);
            const slash = rel.lastIndexOf("/");
            const dir = slash > 0 ? rel.slice(0, slash) : "";
            return (
              <div key={c.path} className={styles.activityFileRow}>
                <button
                  type="button"
                  className={styles.activityFileMain}
                  title={rel}
                  onClick={() => void openChangeDiff(task, c.path)}
                >
                  <Icon name={fileIconName(name, c.path)} size={13} className={styles.activityFileIcon} />
                  <span className={styles.activityFileName}>{name}</span>
                  {dir && <span className={styles.activityFileDir}>{dir}</span>}
                  <span className={styles.activityFileStats}>
                    {c.added > 0 && <span className={styles.added}>+{c.added}</span>}
                    {c.removed > 0 && <span className={styles.removed}>−{c.removed}</span>}
                  </span>
                </button>
                <span className={styles.activityFileActions}>
                  {task.isolation === "worktree" && (
                    <IconButton
                      size="small"
                      icon="check"
                      title="Accept Changes"
                      onClick={() => void acceptTaskFile(task, c.relPath)}
                    />
                  )}
                  <IconButton
                    size="small"
                    icon="revert"
                    title={
                      task.expiredCheckpoints?.baseline
                        ? "File rollback is unavailable because this checkpoint expired."
                        : "Rollback Changes"
                    }
                    disabled={task.expiredCheckpoints?.baseline}
                    onClick={() => void rollbackTaskFile(task, c.relPath)}
                  />
                </span>
              </div>
            );
          })}
        </div>
      )}
      <WorkingSubagents entries={entries} onOpen={onOpenSubagent} />
      {background.length > 0 && <BackgroundTasks key={task.id} task={task} running={background} />}
      {offScreen.length > 0 && <OffScreenBrowsers chats={offScreen} />}
      {schedules.length > 0 && <SessionScheduleStrip schedules={schedules} />}
      {task.queue.length > 0 && <Queue task={task} sendKey={sendQueuedKey} />}
    </div>
  );
}

/** "Commands like `dotnet …`", with the command prefix set as code. */
function ScopeLine({ id, prefix }: { id: string; prefix: string }) {
  const tx = useTx();
  const [before, after = ""] = tx("Commands like {command}").split("{command}");
  return (
    <span id={id} className={styles.approvalScope}>
      {before}
      <code className={styles.approvalCode}>{prefix}</code>
      {after}
    </span>
  );
}

/**
 * The approval the agent waits for: its answers as a list on 1, 2, 3…, the first "allow once"
 * one primary, and Decline and Stop on Esc under it (keys work while the focus isn't in a text
 * field of this session).
 */
function PendingPermission({ task, entry }: { task: AgentTask; entry: PermissionEntry }) {
  const tx = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const shown = usePaneShown();
  const scopeId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const { title, detail, command } = permissionDetails(entry, providerName(task.provider));
  const { numbered, stop } = trayOptions(entry.options);
  const primary = numbered.find((o) => o.kind === "allow_once");
  const answer = (option: string | null) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    void respond(task.id, entry.id, option)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  };
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      // Only while this session holds the focus: keys typed elsewhere never answer for it.
      if (!target || !el.closest(`.${styles.session}`)?.contains(target)) return;
      if (target.closest("input, textarea, [contenteditable='true'], .cm-editor")) return;
      const button =
        e.key === "Escape"
          ? el.querySelector<HTMLButtonElement>(`.${styles.approvalStop}`)
          : Number.isInteger(Number(e.key)) && Number(e.key) >= 1
            ? el.querySelectorAll<HTMLButtonElement>(`.${styles.approvalOption}`)[Number(e.key) - 1]
            : undefined;
      if (!button || button.disabled) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);
  // Answered, the card goes: the focus it had moves on to the composer.
  useLayoutEffect(() => {
    const el = ref.current;
    const area = el?.closest(`.${styles.composerArea}`);
    return () => {
      if (!el?.contains(document.activeElement) && document.activeElement !== document.body) return;
      requestAnimationFrame(() => {
        if (document.activeElement === document.body || !document.activeElement?.isConnected)
          area?.querySelector<HTMLElement>(".cm-content")?.focus({ preventScroll: true });
      });
    };
  }, []);
  const stopLabel = stop ? permissionOption(stop, !!command).label : "";
  return (
    <div ref={ref} role="region" aria-label={title} className={clsx(styles.trayAsk, styles.approval)}>
      <div className={styles.approvalHead}>
        <Icon name="warning" size={14} className={styles.approvalIcon} />
        <span className={styles.permissionTitle}>{title}</span>
      </div>
      {command ? (
        <pre className={styles.permissionCommand} tabIndex={0} aria-label={tx("Command")}>
          <code>{command}</code>
        </pre>
      ) : (
        <span className={styles.permissionDetail}>{shortTitle(task, detail)}</span>
      )}
      {entry.options.length ? (
        <div className={styles.approvalOptions}>
          {numbered.map((o, i) => {
            const { label } = permissionOption(o, !!command);
            const scope = alwaysAllowScope(o, command);
            const describedBy = scope ? `${scopeId}-${i}` : undefined;
            return (
              <button
                key={o.id}
                type="button"
                className={clsx(styles.approvalOption, o === primary && styles.approvalPrimary)}
                aria-label={label}
                aria-describedby={describedBy}
                title={o.name}
                disabled={busy}
                onClick={() => answer(o.id)}
              >
                {i < 9 && (
                  <kbd className={styles.keyBadge} aria-hidden>
                    {i + 1}
                  </kbd>
                )}
                <span className={styles.approvalText}>
                  <span className={styles.approvalLabel}>{label}</span>
                  {scope && describedBy && <ScopeLine id={describedBy} prefix={scope} />}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className={styles.approvalOptions}>
          <Button variant="ghost" size="small" disabled={busy} onClick={() => answer(null)}>
            <T>Cancel</T>
          </Button>
        </div>
      )}
      {stop && (
        <button
          type="button"
          className={styles.approvalStop}
          aria-label={stopLabel}
          title={stop.name}
          disabled={busy}
          onClick={() => answer(stop.id)}
        >
          <kbd className={styles.keyBadge} aria-hidden>
            Esc
          </kbd>
          {stopLabel}
        </button>
      )}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** A request to open the memory picker at `anchor`; `seq` orders requests from different places. */
export interface MemoryRequest {
  seq: number;
  anchor: PickerAnchor;
}

let memorySeq = 0;
export const memoryRequestAt = (anchor: PickerAnchor): MemoryRequest => ({
  seq: ++memorySeq,
  anchor,
});

export function SessionComposer({
  task,
  focusRequest,
  focusRoot,
  entries,
  changes,
  commits,
  onOpenChanges,
  onOpenSubagent,
  headerMemory = null,
}: {
  task: AgentTask;
  focusRequest: number;
  focusRoot: RefObject<HTMLDivElement | null>;
  entries: AgentEntry[] | null;
  changes: AgentChange[] | null;
  commits: readonly AgentCommit[];
  onOpenChanges: () => void;
  onOpenSubagent: (id: string) => void;
  /** A request from the header's context meter to open the memory picker. */
  headerMemory?: MemoryRequest | null;
}) {
  const entryUsage = useMemo(() => summarizeEntriesUsage(entries), [entries]);
  const { sendWith, whileRunning } = useAgentSettings();
  const project = useProject((s) => s.project);
  const composer = useAgents((s) => s.composers.get(task.id)) ?? emptyDraft();
  const providers = useAgents((s) => s.providers);
  const coordinates = task.swarm?.member === "coordinator";
  const mentions = useSwarmMentions(coordinates, task.swarm?.swarmId);
  const { recipient: replyProvider, handoff: changingAgent, choices } = replySettings(task, composer);
  const provider = providers.find((p) => p.id === replyProvider);
  const agentOptions = providers
    .filter((p) => p.installed || p.id === task.provider)
    .map((p) => ({
      value: p.id,
      label: p.name,
      icon: providerIcon(p.id, p.base),
      verbatim: true,
      disabled: !p.installed,
    }));
  const catalog = useAgents((s) => s.modelCatalogs.get(replyProvider));
  const requestingModels = useAgents((s) => s.modelRequests.has(replyProvider));
  const model = task.config.find((o) => o.category === "model");
  const catalogModel = (catalog?.config ?? provider?.config)?.find((o) => o.category === "model");
  const canRefreshModels =
    !changingAgent &&
    task.status !== "archived" &&
    (!!model || !!task.model || !!catalogModel) &&
    !!provider?.installed &&
    project?.trusted !== false;
  const pickerConfig = useMemo(() => {
    if (!canRefreshModels) return task.config;
    if (!model) {
      const recovered: AgentConfigOption =
        catalogModel === undefined
          ? {
              id: "model",
              name: "Model",
              description: null,
              category: "model",
              current: task.model,
              values: [],
              via: "option",
            }
          : { ...catalogModel, current: task.model ?? catalogModel.current };
      return [...task.config, recovered];
    }
    // The agent's current catalog is what a chat can switch to. The session's own list only
    // keeps the model it runs selectable when the catalog no longer offers it.
    const offered = catalogModel?.values;
    if (!offered?.length) return task.config;
    const kept = model.values.filter(
      (v) => (v.value === model.current || v.value === task.model) && !offered.some((o) => o.value === v.value),
    );
    return task.config.map((o) => (o === model ? { ...model, values: [...offered, ...kept] } : o));
  }, [task.config, task.model, model, model?.current, catalogModel, canRefreshModels]);
  const config = changingAgent ? draftConfig(provider, choices) : pickerConfig;
  const handoffModel = changingAgent ? config.find((o) => o.category === "model") : undefined;
  const selectedModel = handoffModel?.current ?? null;
  const unavailableModel =
    !!handoffModel &&
    choices.some((c) => c.id === handoffModel.id && !handoffModel.values.some((v) => v.value === c.value));
  const canDiscoverRecipient =
    changingAgent && provider?.installed && task.status !== "archived" && project?.trusted !== false;
  useEffect(() => {
    if (canDiscoverRecipient) void refreshModelsForProvider(replyProvider, false, selectedModel);
  }, [canDiscoverRecipient, replyProvider, selectedModel, project?.root]);
  const [sending, setSending] = useState(false);
  const configChange = useRef<{ loadingModel: boolean } | null>(null);
  const [configuring, setConfiguring] = useState<typeof configChange.current>(null);
  const addContextRef = useRef<HTMLButtonElement>(null);
  const addAnchor: PickerAnchor = {
    button: addContextRef,
    placement: "bottom-start",
  };
  const [mcpOpenRequest, setMcpOpenRequest] = useState(0);
  const [skillsOpenRequest, setSkillsOpenRequest] = useState(0);
  const [memoryRequest, setMemoryRequest] = useState<MemoryRequest | null>(null);
  // The latest of the composer's own request and the header meter's.
  const memory =
    headerMemory && (!memoryRequest || headerMemory.seq > memoryRequest.seq) ? headerMemory : memoryRequest;
  useAutomationsSync();
  const sessionSchedules = useAutomations((s) => s.snapshot.sessionSchedules);
  const taskSchedules = useMemo(
    () => sessionSchedules.filter((sc) => sc.taskId === task.id),
    [sessionSchedules, task.id],
  );
  const rawAgentCommands = useAgentCommands(
    replyProvider,
    changingAgent ? null : task.id,
    changingAgent ? (provider?.commands ?? NO_COMMANDS) : task.commands,
  );
  const asksAside = !changingAgent && canAskAside(task);
  const agentCommands = useMemo<AgentCommand[]>(() => {
    const builtins: AgentCommand[] = [
      ...(asksAside
        ? [
            {
              name: "btw",
              description: tx("Ask a side question without interrupting the agent"),
              hint: "<question>",
            },
          ]
        : []),
      {
        name: "loop",
        description: tx("Repeat a prompt in this session on an interval"),
        hint: "<10m|1h> <prompt>",
      },
      {
        name: "after",
        description: tx("Send a prompt later after a delay"),
        hint: "<15m|2h> <prompt>",
      },
      {
        name: "automate",
        description: tx("Create a persistent scheduled automation from this session"),
        hint: "<prompt>",
      },
    ];
    const existing = new Set(rawAgentCommands.map((c) => c.name));
    return [...rawAgentCommands, ...builtins.filter((b) => !existing.has(b.name))];
  }, [rawAgentCommands, asksAside]);
  const busy = isBusy(task.status);
  const shellRunning = useAgents((s) => s.shellRunning.has(task.id));
  const queuedEdit = useAgents((s) => s.queuedEdits.get(task.id) ?? null);
  const canStop = busy || shellRunning;
  const [stopPhase, setStopPhase] = useStopPhase(task.id, canStop);
  const hasDraft = canSend(composer);
  const submitDisabled = !hasDraft || unavailableModel || sending || configuring !== null || task.status === "archived";
  const showStopButton = canStop || stopPhase === "pending" || stopPhase === "timedOut";
  const showSubmitButton = !showStopButton || hasDraft;
  // ↑ recalls this conversation's messages, newest first (excluding synthetic recovery turns).
  const history = useMemo(
    () => (entries ?? []).flatMap((e) => (e.type === "user" && !e.recovery && e.text ? [e.text] : [])).reverse(),
    [entries],
  );
  // Only a running turn of an agent that takes messages mid-turn can be steered: otherwise
  // "now" cancels the turn and sends the message next. A message for another agent waits for
  // the turn and starts a new conversation.
  const canSteer =
    !changingAgent &&
    !!task.capabilities?.steer &&
    task.status === "running" &&
    (composer.images.length === 0 || !!task.capabilities.images);
  const steers = whileRunning === "steer" && canSteer;
  // With "While the agent works: steer" and an agent that can't take the message mid-turn, it
  // waits for the turn rather than cancelling it.
  const canAlternate = busy && !changingAgent && (whileRunning === "queue" || steers);
  // Queue or Steer, as chosen beside Stop for this task; the setting decides until then.
  const [chosenMode, setChosenMode] = useState<{
    taskId: string;
    now: boolean;
  } | null>(null);
  const modeNow = canAlternate && (chosenMode?.taskId === task.id ? chosenMode.now : steers);
  const altHeld = useAlternateModifier(canAlternate && hasDraft, sendWith);
  const effectiveNow = canAlternate ? modeNow !== altHeld : false;
  const nowLabel = canSteer ? "Steer" : "Send now";
  const submitLabel = !busy ? "Send" : effectiveNow ? nowLabel : "Queue";
  const primaryKey = sendWith === "enter" ? "↵" : isMacHost() ? "⌘↵" : "Ctrl+↵";
  const alternateKey = sendWith === "enter" ? (isMacHost() ? "⌘↵" : "Ctrl+↵") : isMacHost() ? "⌘⇧↵" : "Ctrl+Shift+↵";
  // When holding the alternate modifier, the other action is triggered by releasing back to the primary shortcut.
  const altShortcut = altHeld ? primaryKey : alternateKey;
  const submitTooltip = !busy
    ? tx("Send")
    : !canAlternate
      ? tx("Queue")
      : effectiveNow
        ? canSteer
          ? tx`Steer (${altShortcut} to queue)`
          : tx`Send now (${altShortcut} to queue)`
        : canSteer
          ? tx`Queue (${altShortcut} to steer)`
          : tx`Queue (${altShortcut} to send now)`;
  // Each mode's key: the chosen one is on the primary shortcut, the other on the alternate.
  const queueKey = modeNow ? alternateKey : primaryKey;
  const nowKey = modeNow ? primaryKey : alternateKey;
  const onStop = () => {
    if (stopPhase === "pending") return;
    setStopPhase("pending");
    void stopTask(task.id);
  };
  const onEditLastQueued = () => {
    const last = task.queue.at(-1);
    if (!last) return;
    void editQueued(task.id, last.id).catch(reportQueueError);
  };
  // With nothing typed, the send-now key sends the oldest queued message instead, one per press.
  const sendsQueued = canAlternate && !hasDraft && task.queue.length > 0 && !queuedEdit;
  const send = (now: boolean) => {
    const next = task.queue[0];
    if (now && sendsQueued && next && !sending) {
      setSending(true);
      sendQueuedNow(task.id, next.id)
        .catch(reportQueueError)
        .finally(() => setSending(false));
      return;
    }
    if (!canSend(composer) || unavailableModel || sending || configChange.current || task.status === "archived") return;
    const aside = asksAside && !queuedEdit && composer.images.length === 0 ? parseBtw(composer.text) : null;
    if (aside !== null) {
      // Only `/btw`: wait for the question.
      if (!aside) return;
      updateComposer(task.id, emptyDraft());
      void askBtw(task.id, aside);
      return;
    }
    const rawSlashName = /^\/([a-z0-9_-]+)/i.exec(composer.text.trim())?.[1]?.toLowerCase();
    const providerOwnsSlash = !!rawSlashName && rawAgentCommands.some((c) => c.name.toLowerCase() === rawSlashName);
    const parsedSchedule =
      composer.images.length === 0 && !providerOwnsSlash ? parseScheduleSlashCommand(composer.text) : null;
    if (parsedSchedule) {
      if (parsedSchedule.kind === "automate") {
        clearQueuedEdit(task.id);
        updateComposer(task.id, emptyDraft());
        openAutomationDialog({
          prefillPrompt: parsedSchedule.prompt,
          prefillSettings: task,
        });
        return;
      }
      setSending(true);
      const kind =
        parsedSchedule.kind === "loop"
          ? ({
              kind: "loop",
              intervalSecs: parsedSchedule.intervalSecs,
            } as const)
          : ({
              kind: "sendLater",
              runAtMs: Date.now() + parsedSchedule.delaySecs * 1000,
            } as const);
      void defaultAutomationsBackend
        .createSessionSchedule({
          taskId: task.id,
          prompt: scheduledPrompt(task, composer, parsedSchedule.prompt),
          kind,
        })
        .then(async () => {
          clearQueuedEdit(task.id);
          updateComposer(task.id, emptyDraft());
          await refreshAutomations();
        })
        .catch((e: unknown) =>
          notifications().notify({
            level: "error",
            title: "Couldn't schedule message",
            body: String(e),
          }),
        )
        .finally(() => setSending(false));
      return;
    }
    setSending(true);
    sendMessage(task.id, !changingAgent && now)
      .catch((e: unknown) =>
        notifications().notify({
          level: "error",
          title: "Couldn't send the message",
          body: String(e),
        }),
      )
      .finally(() => setSending(false));
  };
  const setOption = (id: string, value: string) => {
    if (changingAgent) {
      const changingModel = id === handoffModel?.id && value !== selectedModel;
      const retained = choices.filter(
        (c) => c.id !== id && !(changingModel && config.some((o) => o.id === c.id && isPerModelOption(o))),
      );
      updateComposer(task.id, {
        targetProvider: replyProvider,
        targetConfig: [...retained, { id, value }],
      });
      return;
    }
    const pickerModel = pickerConfig.find((o) => o.category === "model");
    const changingModel = id === pickerModel?.id;
    const loadingModel = changingModel && !model?.values.some((v) => v.value === value);
    const pendingModel = model?.current != null && model.current !== task.model;
    const change = loadingModel || (changingModel && configChange.current) || pendingModel ? { loadingModel } : null;
    if (change) {
      configChange.current = change;
      setConfiguring(change);
    }
    void setTaskConfig(task.id, id, value)
      .catch((e: unknown) =>
        notifications().notify({
          level: "error",
          title: "Couldn't change the setting",
          body: String(e),
        }),
      )
      .finally(() => {
        if (change && configChange.current === change) {
          configChange.current = null;
          setConfiguring(null);
        }
      });
  };
  const openMcp = () => setMcpOpenRequest((n) => n + 1);
  const openSkills = () => setSkillsOpenRequest((n) => n + 1);
  const showMemory = (anchor: PickerAnchor) => setMemoryRequest(memoryRequestAt(anchor));
  const openMemory = () => showMemory(addAnchor);
  const shown = usePaneShown();
  const effortAnnouncement = useEffortFocus(
    focusRoot,
    shown && task.status !== "archived",
    changingAgent ? config : task.config,
    setOption,
  );
  const areaRef = useRef<HTMLDivElement>(null);
  const safety = useSafetyLine(task, changes);
  const hasModelPicker = pickerConfig.some((o) => o.category === "model");
  const switchModel = hasModelPicker
    ? () => areaRef.current?.querySelector<HTMLButtonElement>("[data-model-picker] button")?.click()
    : null;
  const failed = task.status === "failed";
  const limited = task.status === "limited";
  const workStatus = useWorkStatus(task.isolation === "worktree" ? task.id : null);
  const worktreeGone = task.isolation === "worktree" && !!workStatus?.worktreeRemoved;
  const hasBanners =
    task.status === "archived" ||
    worktreeGone ||
    isWaitingForNetwork(task) ||
    isInterrupted(task) ||
    failed ||
    limited ||
    !!queuedEdit;
  // The composer reports Enter as the setting's mode and ⌘↵ (or ⌘⇧↵) as the other one; the mode
  // chosen beside Stop takes the setting's place.
  const submitFromKeys = (settingNow: boolean) => {
    const alternate = settingNow !== (whileRunning === "steer");
    send(canAlternate ? modeNow !== alternate : false);
  };
  return (
    <div ref={areaRef} className={styles.composerArea}>
      <MergeBackCard task={task} />
      <ActivityBar
        task={task}
        entries={entries}
        changes={changes}
        commits={commits}
        schedules={taskSchedules}
        onOpenChanges={onOpenChanges}
        onOpenSubagent={onOpenSubagent}
        sendQueuedKey={sendsQueued ? (whileRunning === "steer" ? primaryKey : alternateKey) : undefined}
      />
      {hasBanners && (
        <div className={styles.bannerStack} data-composer-banner-stack="">
          {task.status === "archived" && (
            <div className={clsx(styles.banner, styles.bannerNeutral)}>
              <span className={styles.bannerText}>
                <T>This task is archived. Unarchive it to continue the conversation.</T>
              </span>
              <IconButton
                icon="undo"
                title="Unarchive"
                onClick={() => void executeAction("agents.unarchiveTasks", [task.id])}
              />
            </div>
          )}
          {worktreeGone && task.status !== "archived" && (
            <div className={clsx(styles.banner, styles.bannerNeutral)}>
              <span className={styles.bannerText}>
                <T>This session's worktree was removed. Resume it to continue the conversation.</T>
              </span>
              <Button size="small" onClick={() => openSessions(task.id)}>
                <T>Resume…</T>
              </Button>
            </div>
          )}
          {isWaitingForNetwork(task) && <WaitingForNetworkCard task={task} />}
          {isInterrupted(task) && <InterruptedCard task={task} safety={safety} />}
          {failed && <FailedCard task={task} entries={entries} safety={safety} />}
          {limited && <UsageLimitCard task={task} entries={entries} safety={safety} onSwitchModel={switchModel} />}
          {queuedEdit && <QueuedEditBanner taskId={task.id} hasStashed={!!queuedEdit.stashed} />}
        </div>
      )}
      <Composer
        id={task.id}
        optimization={
          !task.remote &&
          !queuedEdit &&
          project?.trusted !== false &&
          provider?.installed &&
          !unavailableModel &&
          !configuring &&
          !sending
            ? { provider: replyProvider, config }
            : undefined
        }
        mentions={mentions}
        focusRequest={focusRequest}
        placeholder={queuedEdit ? "Edit queued message" : !busy ? "Reply to the agent" : "Message the agent"}
        root={task.cwd}
        projectRoot={task.projectRoot ?? project?.root ?? task.cwd}
        commands={agentCommands}
        history={history}
        config={changingAgent ? config : task.config}
        onConfig={setOption}
        onSubmit={submitFromKeys}
        onEditLastQueued={task.queue.length > 0 ? onEditLastQueued : undefined}
        addContextRef={addContextRef}
        onOpenMcp={openMcp}
        onOpenSkills={openSkills}
        onOpenMemory={openMemory}
        suggestions={!busy && !queuedEdit && task.status !== "archived" ? task.promptSuggestions : undefined}
        disabled={task.status === "archived" || worktreeGone}
        addMenu={[
          {
            id: "mcp",
            label: "MCP Servers…",
            icon: "plugin",
            disabled: task.status === "archived",
            run: openMcp,
          },
          {
            id: "skills",
            label: "Skills…",
            icon: "skills",
            disabled: task.status === "archived",
            run: openSkills,
          },
          {
            id: "memory",
            label: "Memory…",
            icon: "memory",
            disabled: task.status === "archived",
            run: openMemory,
          },
          { kind: "separator" },
          {
            id: "schedule",
            label: "Schedule or Loop Message",
            icon: "clock",
            disabled: task.status === "archived",
            submenu: scheduleMenuItems(task, composer),
          },
        ]}
        toolbar={
          <>
            <ComposerConfigPickers
              agentName={provider?.name ?? replyProvider}
              agentPicker={(phone) =>
                agentOptions.length > 1 && (
                  <Select
                    variant="ghost"
                    aria-label="Choose Agent for Next Message"
                    aria-description={provider?.name ?? replyProvider}
                    title={provider?.name ?? replyProvider}
                    value={replyProvider}
                    options={agentOptions}
                    disabled={task.status === "archived" || sending}
                    renderValue={(option) =>
                      phone ? (
                        (option?.label ?? replyProvider)
                      ) : (
                        <Icon name={option?.icon ?? providerIcon(replyProvider)} size={14} />
                      )
                    }
                    onChange={(id) =>
                      void executeAction("agents.chooseReplyAgent", {
                        task: task.id,
                        provider: id,
                      })
                    }
                  />
                )
              }
              extraControls={(phone) => <HermesProfilePicker phone={phone} provider={replyProvider} />}
              config={config}
              provider={replyProvider}
              onChange={setOption}
              modelRefresh={
                changingAgent && provider?.installed
                  ? {
                      draft: true,
                      refreshing: requestingModels || !!catalog?.refreshing,
                      loadingSettings:
                        !!selectedModel &&
                        !(catalog ?? provider).thoughtLevels?.[selectedModel] &&
                        (requestingModels || !!catalog?.refreshing),
                      retryAtMs: catalog?.retryAtMs ?? null,
                      error: requestingModels ? null : (catalog?.error ?? null),
                      onRefresh: () => void refreshModelsForProvider(replyProvider, true, selectedModel),
                    }
                  : canRefreshModels
                    ? {
                        refreshing: requestingModels || (catalog?.refreshing ?? false),
                        loadingSettings: configuring?.loadingModel,
                        retryAtMs: catalog?.retryAtMs ?? null,
                        error: requestingModels ? null : (catalog?.error ?? null),
                        onOpen: () => void refreshTaskModels(task.id, false),
                        onRefresh: () => void executeAction("agents.refreshModels", task.id),
                      }
                    : undefined
              }
            />
            <McpPicker
              swarm={!!task.swarm}
              provider={task.provider}
              overrides={task.mcpOverrides}
              workbench={task.toolProfile === "workbench" ? "session" : null}
              usageByServer={entryUsage.mcpByServer}
              disabled={task.status === "archived"}
              busy={busy}
              openRequest={mcpOpenRequest}
              externalAnchor={addAnchor}
              onChange={(next) =>
                void setTaskMcpOverrides(task.id, next).catch((e: unknown) =>
                  notifications().notify({
                    level: "error",
                    title: "Couldn't change the setting",
                    body: String(e),
                  }),
                )
              }
            />
            <SkillsPicker
              provider={task.provider}
              overrides={task.skillOverrides}
              usageBySkill={entryUsage.skillsByName}
              disabled={task.status === "archived"}
              busy={busy}
              openRequest={skillsOpenRequest}
              externalAnchor={addAnchor}
              onChange={(next) =>
                void setTaskSkillOverrides(task.id, next).catch((e: unknown) =>
                  notifications().notify({
                    level: "error",
                    title: "Couldn't change the setting",
                    body: String(e),
                  }),
                )
              }
            />
            <MemoryPicker
              provider={task.provider}
              overrides={task.memoryOverrides}
              usageByPath={entryUsage.memoryPaths}
              disabled={task.status === "archived"}
              busy={busy}
              openRequest={memory?.seq ?? 0}
              externalAnchor={memory?.anchor ?? addAnchor}
              onChange={(next) =>
                void setTaskMemoryOverrides(task.id, next).catch((e: unknown) =>
                  notifications().notify({
                    level: "error",
                    title: "Couldn't change the setting",
                    body: String(e),
                  }),
                )
              }
            />
          </>
        }
        actions={
          <>
            {canAlternate && !queuedEdit && (
              <SegmentedControl
                aria-label={tx("When to send")}
                className={styles.sendMode}
                value={modeNow ? "now" : "queue"}
                options={[
                  {
                    value: "queue",
                    label: "Queue",
                    detail: tx`Send when the agent is done (${queueKey})`,
                  },
                  {
                    value: "now",
                    label: nowLabel,
                    detail: canSteer
                      ? tx`Send into the agent's turn (${nowKey})`
                      : tx`Stop the turn and send (${nowKey})`,
                  },
                ]}
                onChange={(mode) => setChosenMode({ taskId: task.id, now: mode === "now" })}
              />
            )}
            {showSubmitButton && (
              <SubmitButton
                label={submitLabel}
                tooltip={submitTooltip}
                pending={sending}
                variant={submitLabel === "Queue" ? "ghost" : "primary"}
                disabled={submitDisabled}
                onClick={() => {
                  if (stopPhase === "landed") return;
                  send(effectiveNow);
                }}
              />
            )}
            {showStopButton && (
              <SubmitButton
                label={stopPhase === "pending" ? "Stopping…" : "Stop"}
                pending={stopPhase === "pending"}
                variant="secondary"
                disabled={stopPhase === "pending"}
                onClick={onStop}
              />
            )}
          </>
        }
      />
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {effortAnnouncement ? tx("Effort: {level}").replace("{level}", effortAnnouncement) : ""}
      </span>
    </div>
  );
}

/** Messages waiting for the turn to end: send now, edit, or drop. */
const BACKGROUND_ICON: Record<string, IconName> = {
  local_bash: "terminal",
  monitor: "eye",
};

/** What the agent runs in the background; its subagents show as chips of their own. */
function BackgroundTasks({ task, running }: { task: AgentTask; running: AgentBackgroundTask[] }) {
  const tx = useTx();
  const [expanded, setExpanded] = useState(false);
  const grouped = running.length > 1;
  const fail = (e: unknown) =>
    notifications().notify({
      level: "error",
      title: "Couldn't stop the background task",
      body: String(e),
    });
  const rows =
    (!grouped || expanded) &&
    running.map((background) => (
      <div key={background.id} className={styles.backgroundTask}>
        <Icon name={BACKGROUND_ICON[background.kind] ?? "clock"} size={12} className={styles.muted} />
        <span className={styles.backgroundText} title={background.description}>
          {background.description || background.kind}
        </span>
        {background.startedMs != null && <Elapsed since={background.startedMs} />}
        {task.capabilities?.backgroundTasks && (
          <IconButton
            icon="stop"
            title="Stop"
            size="small"
            onClick={() => void stopBackgroundTask(task.id, background.id).catch(fail)}
          />
        )}
      </div>
    ));
  if (!grouped) return <div aria-label={tx("Running in the background")}>{rows}</div>;

  const label = tx("Background tasks · {count} running").replace("{count}", String(running.length));
  return (
    <div className={styles.background}>
      <div className={styles.activityStrip}>
        <button
          type="button"
          className={styles.activityChip}
          aria-expanded={expanded}
          title={label}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon
            name="chevron-right"
            size={11}
            className={clsx(styles.activityChevron, expanded && styles.activityChevronOpen)}
          />
          <Icon name="terminal" size={12} />
          <span className={styles.activityChipText}>{label}</span>
        </button>
      </div>
      {expanded && <div className={styles.activityDrawer}>{rows}</div>}
    </div>
  );
}

interface OffScreenChat {
  id: string;
  title: string;
  /** Its checkout, its page, its browser's tabs and what it does there. */
  line: string;
}

/** The other chats that use a browser in a checkout this window does not show. */
function useOffScreenBrowsers(current: string): OffScreenChat[] {
  const tx = useTx();
  const byTask = useBrowserActivity((s) => s.byTask);
  const tasks = useAgents((s) => s.tasks);
  return useMemo(() => {
    const chats: OffScreenChat[] = [];
    for (const [id, activity] of byTask) {
      const other = id === current ? undefined : tasks.get(id);
      if (!other || !worksElsewhere(other)) continue;
      const tabs = activity.tabs === 1 ? tx("1 tab") : tx("{count} tabs").replace("{count}", String(activity.tabs));
      const line = [other.branch ?? basename(other.cwd), activity.address, tabs, activity.doing];
      chats.push({ id, title: other.title, line: line.filter(Boolean).join(" · ") });
    }
    return chats;
  }, [byTask, tasks, current, tx]);
}

/** "Also running, off screen": each chat at work in another checkout's browser, and the way to it. */
function OffScreenBrowsers({ chats }: { chats: readonly OffScreenChat[] }) {
  const tx = useTx();
  const label = tx("Also running, off screen");
  return (
    <div className={styles.background} role="group" aria-label={label}>
      <span className={styles.offScreenLabel}>{label}</span>
      {chats.map((chat) => (
        <div key={chat.id} className={styles.backgroundTask}>
          <Icon name="web" size={12} className={styles.muted} />
          <span className={styles.backgroundText} title={`${chat.title} · ${chat.line}`}>
            <span className={styles.offScreenTitle}>{chat.title}</span> {chat.line}
          </span>
          <Button size="small" onClick={() => openTask(chat.id)}>
            {tx("Switch to Session")}
          </Button>
        </div>
      ))}
    </div>
  );
}

function Queue({ task, sendKey }: { task: AgentTask; sendKey?: string }) {
  const asks = useQueuedAsks((s) => s.byTask.get(task.id));
  const project = useProject((s) => s.project);
  const roots = {
    root: task.cwd,
    projectRoot: task.projectRoot ?? project?.root ?? task.cwd,
    members: project?.workspace?.projects,
  };
  return (
    <div className={styles.queue} aria-label={tx("Queued messages")}>
      {task.queue.map((q, i) => {
        const ask = asks?.get(q.prompt.text);
        return ask ? (
          <QueuedAskRow key={q.id} task={task} item={q} ask={ask} />
        ) : (
          <QueueRow
            key={q.id}
            task={task.id}
            item={q}
            text={queuedPromptText(q.prompt, roots)}
            sendKey={i === 0 ? sendKey : undefined}
          />
        );
      })}
    </div>
  );
}

function QueuedEditBanner({ taskId, hasStashed }: { taskId: string; hasStashed: boolean }) {
  const [pending, setPending] = useState(false);
  return (
    <div className={styles.queuedEditBanner} role="status">
      <Icon name="edit" size={12} className={styles.muted} />
      <span className={styles.queuedEditLabel}>
        <T>Editing queued message</T>
        {hasStashed && (
          <span className={styles.queuedEditHint}>
            {" · "}
            <T>Draft preserved</T>
          </span>
        )}
      </span>
      <Button
        size="small"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          setPending(true);
          void cancelQueuedEdit(taskId)
            .catch((e: unknown) =>
              notifications().notify({
                level: "error",
                title: "Couldn't restore the queued message",
                body: String(e),
              }),
            )
            .finally(() => setPending(false));
        }}
      >
        <T>Cancel</T>
      </Button>
    </div>
  );
}

/** Reports a failed queue action. The backend already published the current queue when it found the item gone. */
function reportQueueError(e: unknown) {
  if (!isErrorKind(e, "outOfSync"))
    notifications().notify({ level: "error", title: "Couldn't update the queue", body: String(e) });
}

function QueueRow({ task, item, text, sendKey }: { task: string; item: AgentQueued; text: string; sendKey?: string }) {
  const [pending, setPending] = useState(false);
  const target = useAgents(
    (s) => s.providers.find((p) => p.id === item.prompt.targetProvider)?.name ?? item.prompt.targetProvider,
  );
  async function run(action: (task: string, queued: string) => Promise<unknown>) {
    if (pending) return;
    setPending(true);
    try {
      await action(task, item.id);
    } catch (e) {
      reportQueueError(e);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className={styles.queued}>
      <Icon name="pause" size={12} className={clsx(styles.muted, styles.queuedIcon)} />
      <span className={styles.queuedText} title={text || undefined}>
        {target && <strong>{text ? `${target} · ` : target}</strong>}
        {text || (!target && <T>Queued</T>)}
      </span>
      <span className={styles.queuedActions}>
        <IconButton
          icon="arrow-up"
          title="Send now"
          shortcut={sendKey}
          disabled={pending}
          onClick={() => void run(sendQueuedNow)}
        />
        <IconButton icon="edit" title="Edit" disabled={pending} onClick={() => void run(editQueued)} />
        <IconButton icon="close" title="Remove" disabled={pending} onClick={() => void run(removeQueued)} />
      </span>
    </div>
  );
}

function scheduledPrompt(task: AgentTask, composer: ComposerDraft, text: string) {
  return {
    targetProvider: task.provider,
    ...promptOf(task.id, { ...composer, text }),
  };
}

function scheduleMenuItems(task: AgentTask, composer: ComposerDraft): MenuItem[] {
  const draftText = composer.text;
  const hasDraft = !!draftText.trim();

  const scheduleDelayed = async (delaySecs: number) => {
    const text = draftText.trim();
    if (!text) return;
    try {
      await defaultAutomationsBackend.createSessionSchedule({
        taskId: task.id,
        prompt: scheduledPrompt(task, composer, text),
        kind: { kind: "sendLater", runAtMs: Date.now() + delaySecs * 1000 },
      });
      updateComposer(task.id, emptyDraft());
      await refreshAutomations();
    } catch (e: unknown) {
      notifications().notify({
        level: "error",
        title: "Couldn't schedule message",
        body: String(e),
      });
    }
  };

  const scheduleLoop = async (intervalSecs: number) => {
    const text = draftText.trim();
    if (!text) return;
    try {
      await defaultAutomationsBackend.createSessionSchedule({
        taskId: task.id,
        prompt: scheduledPrompt(task, composer, text),
        kind: { kind: "loop", intervalSecs },
      });
      updateComposer(task.id, emptyDraft());
      await refreshAutomations();
    } catch (e: unknown) {
      notifications().notify({
        level: "error",
        title: "Couldn't schedule message",
        body: String(e),
      });
    }
  };

  return [
    {
      kind: "item",
      id: "later-15m",
      label: "Send in 15 minutes",
      icon: "clock",
      disabled: !hasDraft,
      run: () => void scheduleDelayed(15 * 60),
    },
    {
      kind: "item",
      id: "later-1h",
      label: "Send in 1 hour",
      icon: "clock",
      disabled: !hasDraft,
      run: () => void scheduleDelayed(60 * 60),
    },
    {
      kind: "item",
      id: "later-tomorrow",
      label: "Send tomorrow at 09:00",
      icon: "clock",
      disabled: !hasDraft,
      run: () => {
        const next = new Date();
        next.setDate(next.getDate() + 1);
        next.setHours(9, 0, 0, 0);
        const delaySecs = Math.max(10, Math.round((next.getTime() - Date.now()) / 1000));
        void scheduleDelayed(delaySecs);
      },
    },
    { kind: "separator" },
    {
      kind: "item",
      id: "loop-10m",
      label: "Loop every 10 minutes (/loop 10m)",
      icon: "refresh",
      disabled: !hasDraft,
      run: () => void scheduleLoop(10 * 60),
    },
    {
      kind: "item",
      id: "loop-1h",
      label: "Loop every 1 hour (/loop 1h)",
      icon: "refresh",
      disabled: !hasDraft,
      run: () => void scheduleLoop(60 * 60),
    },
    { kind: "separator" },
    {
      kind: "item",
      id: "save-automation",
      label: "Save as Persistent Automation…",
      icon: "plus",
      run: () => {
        const prefill = draftText.trim();
        if (prefill) updateComposer(task.id, emptyDraft());
        openAutomationDialog({ prefillPrompt: prefill, prefillSettings: task });
      },
    },
  ];
}

function SessionScheduleStrip({ schedules }: { schedules: readonly SessionSchedule[] }) {
  return (
    <div className={autoStyles.sessionSchedules} data-testid="session-schedule-strip">
      {schedules.map((sc) => (
        <div key={sc.id} className={autoStyles.sessionScheduleRow} data-testid={`session-schedule-${sc.id}`}>
          <div className={autoStyles.sessionScheduleInfo}>
            <Icon name={sc.kind.kind === "loop" ? "refresh" : "clock"} size={12} />
            <strong>
              {sc.kind.kind === "loop" ? (
                <>
                  <T>Every</T> {formatLoopInterval(sc.kind.intervalSecs)}
                </>
              ) : (
                <>
                  <T>Send at</T> {formatShortTimestamp(sc.kind.runAtMs)}
                </>
              )}
            </strong>
            {sc.paused && (
              <span className={autoStyles.tag} title={sc.pausedReason ?? undefined}>
                <T>Paused</T>
              </span>
            )}
            <span className={autoStyles.sessionSchedulePrompt} title={sc.prompt.text}>
              {sc.prompt.text}
            </span>
            {sc.pausedReason && (
              <span className={autoStyles.fieldHint} style={{ color: "var(--warning)" }}>
                {sc.pausedReason}
              </span>
            )}
          </div>
          <div className={autoStyles.rowActions}>
            <IconButton
              icon="arrow-up"
              size="small"
              title="Send Now"
              onClick={() =>
                void defaultAutomationsBackend
                  .runSessionScheduleNow(sc.id)
                  .then(() => refreshAutomations())
                  .catch((e: unknown) =>
                    notifications().notify({
                      level: "error",
                      title: "Couldn't schedule message",
                      body: String(e),
                    }),
                  )
              }
            />
            <IconButton
              icon={sc.paused ? "resume" : "pause"}
              size="small"
              title={sc.paused ? "Resume" : "Pause"}
              onClick={() =>
                void defaultAutomationsBackend
                  .setSessionSchedulePaused(sc.id, !sc.paused)
                  .then(() => refreshAutomations())
                  .catch((e: unknown) =>
                    notifications().notify({
                      level: "error",
                      title: "Couldn't schedule message",
                      body: String(e),
                    }),
                  )
              }
            />
            <IconButton
              icon="close"
              size="small"
              title="Cancel Schedule"
              onClick={() =>
                void defaultAutomationsBackend
                  .deleteSessionSchedule(sc.id)
                  .then(() => refreshAutomations())
                  .catch((e: unknown) =>
                    notifications().notify({
                      level: "error",
                      title: "Couldn't schedule message",
                      body: String(e),
                    }),
                  )
              }
            />
          </div>
        </div>
      ))}
    </div>
  );
}
