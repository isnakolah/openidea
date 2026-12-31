import type {
  AgentBackgroundTask,
  AgentChange,
  AgentCommand,
  AgentCommit,
  AgentConfigOption,
  AgentEntry,
  AgentQueued,
  AgentRecordedChange,
  AgentTask,
  SendKey,
  SessionSchedule_Serialize as SessionSchedule,
} from "@/bindings";
import { executeAction } from "@/platform/actions";
import { WorkspaceActions } from "@/phone/WorkspaceViews";
import { tx, useTx } from "@/platform/i18n";
import { isMacHost } from "@/platform/keymap";
import { isErrorKind } from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import {
  Button,
  Icon,
  IconButton,
  ProgressBar,
  SegmentedControl,
  Select,
  T,
  tooltipAttrs,
  type IconName,
  type MenuItem,
  type SelectOption,
} from "@/ui";
import { notifications, useBrowserActivity, usePaneShown } from "@/workbench/contributions";
import clsx from "clsx";
import { Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { PhoneSession } from "../phoneTasks";
import { Composer } from "../Composer";
import { ComposerConfigPickers } from "../ConfigPickers";
import { HermesProfilePicker } from "../HermesProfilePicker";
import { McpPicker } from "../McpPicker";
import { MemoryPicker } from "../MemoryPicker";
import { summarizeEntriesUsage } from "../observabilityModel";
import type { PickerAnchor } from "../SessionPicker";
import { SkillsPicker } from "../SkillsPicker";
import styles from "../Session.module.css";
import { Shelf } from "./Shelf";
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
  UNREPORTED_MODEL,
  withCustomModels,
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
  providerLogo,
} from "../model";
import { deriveRecordedChangesFromEntries, uncoveredRecorded } from "../recordedChanges";
import { readCardMessage } from "../requests/cardAnswers";
import { clearRound } from "../requests/dockState";
import { RequestDock } from "../requests/RequestDock";
import { ClaudeStatusline } from "../statusline/ClaudeStatusline";
import {
  agentIcon,
  cancelQueuedEdit,
  clearConsumedDraft,
  dismissInterruptedTask,
  stopTask,
  editQueued,
  refreshTaskModels,
  replySettings,
  promptOf,
  NO_COMMANDS,
  customModels,
  draftConfig,
  openTask,
  refreshModelsForProvider,
  removeQueued,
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
import { BackgroundOutput } from "./BackgroundOutput";
import type { QuestionAnswer } from "./QuestionForm";
import { shortDuration } from "./SessionHeader";
import { Elapsed } from "./WorkingRow";
import { useNow, usePassed, type UserEntry } from "./shared";
import { useSwarmMentions } from "../swarmMentions";
import { WorkingSubagents } from "./toolEntries";
import { stripSwarmCommand } from "../swarm";
import { SwarmToggle, useSwarmAvailable } from "../SwarmToggle";
import { openSessions, useWorkStatus } from "../sessions/sessionsState";
import { MergeBackCard } from "../sessions/MergeBack";
import { useQueuedAsks } from "../askBox/enqueue";
import { QueuedAskRow } from "../askBox/QueuedAsk";
import { SideQuestions } from "../sideQuestion/SideQuestions";
import { askBtw, canAskAside, parseBtw } from "../sideQuestion/store";
import { worksElsewhere } from "../sessionArrival";

const NO_CHANGES: readonly AgentChange[] = [];

const SWARM_HINT = "<task>";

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
  announcement,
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
  /** What a screen reader hears, for a card whose text ticks; the card itself is then no live region. */
  announcement?: string;
  actions: ReactNode;
}) {
  return (
    <div
      className={clsx(styles.banner, styles.recovery, tone === "danger" && styles.recoveryDanger)}
      role={announcement != null ? undefined : tone === "danger" ? "alert" : "status"}
    >
      {announcement != null && (
        <span className={styles.srOnly} role="status">
          {announcement}
        </span>
      )}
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
  const probing = wait > 0;
  const title = tx("Connection lost");
  const meta = probing ? tx`retrying in ${wait}s` : tx("checking connectivity");
  // The countdown ticks; a screen reader hears the state only when it changes.
  const [announced, setAnnounced] = useState(`${title}, ${meta}`);
  const announcedProbing = useRef(probing);
  useEffect(() => {
    if (announcedProbing.current === probing) return;
    announcedProbing.current = probing;
    setAnnounced(`${title}, ${meta}`);
  }, [probing, title, meta]);
  return (
    <RecoveryCard
      icon="clock"
      title={title}
      meta={meta}
      announcement={announced}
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
  const detail = resets == null ? null : tx`Your limit resets at ${time}, in ${wait}.`;
  const canRetry = !!retry && resets == null;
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

/** What runs or waits beside the conversation: subagents, background tasks, other chats' browsers, schedules.
 */
function ActivityBar({
  task,
  entries,
  schedules,
  onOpenSubagent,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  schedules: readonly SessionSchedule[];
  onOpenSubagent: (id: string) => void;
}) {
  /** The background task whose output is open; it stays listed when it ends, until it is closed. */
  const [openOutput, setOpenOutput] = useState<{ task: string; background: AgentBackgroundTask } | null>(null);
  const workingSubagents = (entries ?? []).some(
    (e) => e.type === "subagent" && (e.status === "running" || e.status === "needsInput"),
  );
  const running = (task.background ?? []).filter((b) => b.kind !== "local_agent");
  const open = openOutput?.task === task.id ? openOutput.background : null;
  const background = open && !running.some((b) => b.id === open.id) ? [open, ...running] : running;
  const offScreen = useOffScreenBrowsers(task.id);
  if (!workingSubagents && !background.length && !offScreen.length && !schedules.length) return null;

  return (
    <div className={styles.activityBar}>
      <WorkingSubagents taskId={task.id} entries={entries} onOpen={onOpenSubagent} />
      {background.length > 0 && (
        <BackgroundTasks
          key={task.id}
          task={task}
          listed={background}
          open={open}
          setOpen={(next) => setOpenOutput(next && { task: task.id, background: next })}
        />
      )}
      {offScreen.length > 0 && <OffScreenBrowsers chats={offScreen} />}
      {schedules.length > 0 && <SessionScheduleStrip schedules={schedules} />}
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
  drafts,
  changes,
  recordedChanges,
  commits,
  onOpenChanges,
  onOpenSubagent,
  headerMemory = null,
}: {
  task: AgentTask;
  focusRequest: number;
  focusRoot: RefObject<HTMLDivElement | null>;
  entries: AgentEntry[] | null;
  /** Answers being typed to the agent's questions. */
  drafts: RefObject<Map<string, QuestionAnswer[]>>;
  changes: AgentChange[] | null;
  recordedChanges?: AgentRecordedChange[];
  commits: readonly AgentCommit[];
  onOpenChanges: () => void;
  onOpenSubagent: (id: string) => void;
  /** A request from the header's context meter to open the memory picker. */
  headerMemory?: MemoryRequest | null;
}) {
  const entryUsage = useMemo(() => summarizeEntriesUsage(entries), [entries]);
  const recorded = useMemo(
    () =>
      changes === null
        ? undefined
        : uncoveredRecorded(
            recordedChanges ?? deriveRecordedChangesFromEntries(entries ?? undefined, task.cwd),
            changes,
            commits,
          ),
    [changes, recordedChanges, entries, task.cwd, commits],
  );
  const t = useTx();
  const { sendWith, whileRunning } = useAgentSettings();
  const project = useProject((s) => s.project);
  const remote = useRemote((s) => s.session !== null);
  const composer = useAgents((s) => s.composers.get(task.id)) ?? emptyDraft();
  const providers = useAgents((s) => s.providers);
  const coordinates = task.swarm?.member === "coordinator";
  const showSwarmOption = !remote && !task.swarm && !task.remote;
  const canStartSwarm = showSwarmOption && task.status !== "archived";
  const swarmAvailable = useSwarmAvailable(showSwarmOption);
  const swarmPrompt = canStartSwarm ? stripSwarmCommand(composer.text) : null;
  const swarmOn = canStartSwarm && (!!composer.swarm || swarmPrompt !== null);
  const setSwarm = (on: boolean) => {
    updateComposer(task.id, { swarm: on || undefined });
    const rest = stripSwarmCommand(composer.text);
    if (!on && rest !== null) updateComposer(task.id, { text: rest });
  };
  const mentions = useSwarmMentions(coordinates || swarmOn, task.swarm?.swarmId);
  const { recipient: replyProvider, handoff: changingAgent, choices } = replySettings(task, composer);
  const provider = providers.find((p) => p.id === replyProvider);
  const hidden = useAgents((s) => s.hiddenProviders);
  const agentOptions = providers
    .filter((p) => p.id === task.provider || (p.installed && !hidden.includes(p.id)))
    .map((p) => ({
      value: p.id,
      label: p.name,
      icon: providerLogo(p),
      verbatim: true,
      disabled: !p.installed,
    }));
  // A chat with Claude needs no agent picker (Choose Agent for Next Message still changes it);
  // one with another agent keeps it, as the way back.
  const showsAgents = agentOptions.length > 1 && (provider?.base ?? replyProvider) !== "claude";
  const catalog = useAgents((s) => s.modelCatalogs.get(replyProvider));
  const requestingModels = useAgents((s) => s.modelRequests.has(replyProvider));
  const model = task.config.find((o) => o.category === "model");
  const typedModels = useProject((s) => customModels(provider, s.settings));
  const catalogModel = (catalog?.config ?? provider?.config)?.find((o) => o.category === "model");
  const canRefreshModels =
    !changingAgent &&
    task.status !== "archived" &&
    (!!model || !!task.model || !!catalogModel || !!typedModels) &&
    !!provider?.installed &&
    project?.trusted !== false;
  const pickerConfig = useMemo(() => {
    if (!canRefreshModels) return task.config;
    if (!model) {
      const recovered: AgentConfigOption =
        catalogModel === undefined
          ? { ...UNREPORTED_MODEL, current: task.model }
          : { ...catalogModel, current: task.model ?? catalogModel.current };
      return [...task.config, ...withCustomModels([recovered], typedModels)];
    }
    // The agent's current catalog is what a chat can switch to. The session's own list only
    // keeps the model it runs selectable when the catalog no longer offers it.
    const offered = catalogModel?.values;
    if (!offered?.length) return [...withCustomModels(task.config, typedModels)];
    const kept = model.values.filter(
      (v) => (v.value === model.current || v.value === task.model) && !offered.some((o) => o.value === v.value),
    );
    const config = task.config.map((o) => (o === model ? { ...model, values: [...offered, ...kept] } : o));
    return [...withCustomModels(config, typedModels)];
  }, [task.config, task.model, model, model?.current, catalogModel, canRefreshModels, typedModels]);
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
              description: t("Ask a side question without interrupting the agent"),
              hint: "<question>",
            },
          ]
        : []),
      ...(canStartSwarm
        ? [
            {
              name: "swarm",
              description: t("Plan a team of agents that work on this in parallel"),
              hint: SWARM_HINT,
            },
          ]
        : []),
      {
        name: "loop",
        description: t("Repeat a prompt in this session on an interval"),
        hint: "<10m|1h> <prompt>",
      },
      {
        name: "after",
        description: t("Send a prompt later after a delay"),
        hint: "<15m|2h> <prompt>",
      },
      {
        name: "automate",
        description: t("Create a persistent scheduled automation from this session"),
        hint: "<prompt>",
      },
    ];
    const existing = new Set(rawAgentCommands.map((c) => c.name));
    return [...rawAgentCommands, ...builtins.filter((b) => !existing.has(b.name))];
  }, [rawAgentCommands, asksAside, canStartSwarm, t]);
  const phone = useContext(PhoneSession);
  const busy = isBusy(task.status);
  // While only subagents still work, a message starts a turn at once.
  const queues = busy && !task.turnEnded;
  const shellRunning = useAgents((s) => s.shellRunning.has(task.id));
  const queuedEdit = useAgents((s) => s.queuedEdits.get(task.id) ?? null);
  const canStop = busy || shellRunning;
  const [stopPhase, setStopPhase] = useStopPhase(task.id, canStop);
  const hasDraft =
    canSend(composer) &&
    (swarmPrompt === null ||
      swarmPrompt.trim() !== "" ||
      composer.images.length > 0 ||
      composer.files.some((f) => f.attached));
  const submitDisabled = !hasDraft || unavailableModel || sending || configuring !== null || task.status === "archived";
  const showStopButton = canStop || stopPhase === "pending" || stopPhase === "timedOut";
  const showSubmitButton = hasDraft || sending;
  // ↑ recalls this conversation's messages, newest first (excluding synthetic recovery turns).
  const history = useMemo(
    () =>
      (entries ?? [])
        .flatMap((e) => (e.type === "user" && !e.recovery && e.text && !readCardMessage(e.text) ? [e.text] : []))
        .reverse(),
    [entries],
  );
  // Only a running turn of an agent that takes messages mid-turn can be steered: otherwise
  // "now" cancels the turn and sends the message next. A message for another agent waits for
  // the turn and starts a new conversation.
  const canSteer =
    !changingAgent &&
    !swarmOn &&
    !!task.capabilities?.steer &&
    task.status === "running" &&
    (composer.images.length === 0 || !!task.capabilities.images);
  const steers = whileRunning === "steer" && canSteer;
  // With "While the agent works: steer" and an agent that can't take the message mid-turn, it
  // waits for the turn rather than cancelling it.
  const canAlternate = queues && !changingAgent && (whileRunning === "queue" || steers);
  // Queue or Steer, as chosen beside Stop for this task; the setting decides until then.
  const [chosenMode, setChosenMode] = useState<{
    taskId: string;
    now: boolean;
  } | null>(null);
  const modeNow = canAlternate && (chosenMode?.taskId === task.id ? chosenMode.now : steers);
  const altHeld = useAlternateModifier(canAlternate && hasDraft, sendWith);
  const effectiveNow = canAlternate ? modeNow !== altHeld : false;
  const nowLabel = canSteer ? "Steer" : "Send now";
  const submitLabel = !queues ? (swarmOn ? "Start Swarm" : "Send") : effectiveNow ? nowLabel : "Queue";
  const primaryKey = sendWith === "enter" ? "↵" : isMacHost() ? "⌘↵" : "Ctrl+↵";
  const alternateKey = sendWith === "enter" ? (isMacHost() ? "⌘↵" : "Ctrl+↵") : isMacHost() ? "⌘⇧↵" : "Ctrl+Shift+↵";
  // When holding the alternate modifier, the other action is triggered by releasing back to the primary shortcut.
  const altShortcut = altHeld ? primaryKey : alternateKey;
  const submitTooltip = !queues
    ? swarmOn
      ? t("Start Swarm")
      : t("Send")
    : !canAlternate
      ? t("Queue")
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
  // With nothing typed, the send-now key sends the oldest waiting or queued message instead, one per press.
  const next = task.steering?.[0] ?? task.queue[0];
  const sendsQueued = canAlternate && !hasDraft && !!next && !queuedEdit;
  const send = (now: boolean) => {
    if (hasDraft) clearRound(task.id);
    if (now && sendsQueued && next && !sending) {
      setSending(true);
      sendQueuedNow(task.id, next.id)
        .catch(reportQueueError)
        .finally(() => setSending(false));
      return;
    }
    if (!hasDraft || unavailableModel || sending || configChange.current || task.status === "archived") return;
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
        clearConsumedDraft(task.id, composer);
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
          clearConsumedDraft(task.id, composer);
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
  // The limit card goes once its window has reset; the composer sends again from then on.
  const limitReset = usePassed(task.status === "limited" ? (task.resetsMs ?? null) : null);
  const limited = task.status === "limited" && !limitReset;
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
      {/* One frame from the top down: progress, what runs, what waits for the user, the message. */}
      <div className={styles.messageFrame} data-testid="activity-bar">
        <Shelf
          task={task}
          entries={entries}
          changes={changes ?? NO_CHANGES}
          recorded={recorded}
          commits={commits}
          onOpenChanges={onOpenChanges}
        />
        <ActivityBar task={task} entries={entries} schedules={taskSchedules} onOpenSubagent={onOpenSubagent} />
        <SideQuestions task={task} />
        {!phone && <RequestDock task={task} entries={entries} drafts={drafts} />}
        {(task.queue.length > 0 || !!task.steering?.length) && (
          <Queue
            task={task}
            sendKey={sendsQueued ? (whileRunning === "steer" ? primaryKey : alternateKey) : undefined}
          />
        )}
        <Composer
          id={task.id}
          className={styles.framedComposer}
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
          placeholder={queuedEdit ? "Edit queued message" : !queues ? "Reply to the agent" : "Message the agent"}
          root={task.cwd}
          projectRoot={task.projectRoot ?? project?.root ?? task.cwd}
          capabilities={task.capabilities}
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
            ...(showSwarmOption
              ? [
                  {
                    id: "swarm",
                    label: "Swarm",
                    icon: "swarm" as const,
                    checked: swarmOn,
                    disabled: task.status === "archived" || (!swarmAvailable && !swarmOn),
                    run: () => setSwarm(!swarmOn),
                  },
                  { kind: "separator" as const },
                ]
              : []),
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
                agentPicker={(phone) => {
                  const picker = showsAgents && (
                    <Select
                      variant="ghost"
                      aria-label={swarmOn ? t("Coordinator") : "Choose Agent for Next Message"}
                      aria-description={provider?.name ?? replyProvider}
                      title={
                        swarmOn
                          ? `${t("Coordinator")}: ${provider?.name ?? replyProvider}`
                          : (provider?.name ?? replyProvider)
                      }
                      value={replyProvider}
                      options={agentOptions}
                      disabled={task.status === "archived" || sending}
                      renderValue={(option) =>
                        phone ? (
                          (option?.label ?? replyProvider)
                        ) : (
                          <Icon name={option?.icon ?? agentIcon(replyProvider, providers)} size={14} />
                        )
                      }
                      onChange={(id) =>
                        void executeAction("agents.chooseReplyAgent", {
                          task: task.id,
                          provider: id,
                        })
                      }
                    />
                  );
                  if (phone) return picker;
                  return (
                    <>
                      {showSwarmOption && <SwarmToggle on={swarmOn} available={swarmAvailable} onChange={setSwarm} />}
                      {picker}
                    </>
                  );
                }}
                extraControls={(phone) => (
                  <>
                    <HermesProfilePicker phone={phone} provider={replyProvider} />
                    {showSwarmOption && phone && (
                      <SwarmToggle phone on={swarmOn} available={swarmAvailable} onChange={setSwarm} />
                    )}
                  </>
                )}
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
                swarm={!!task.swarm || swarmOn}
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
              {canAlternate && hasDraft && !queuedEdit && (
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
                  label={stopPhase === "pending" ? "Stopping…" : phone ? "Stop This Turn" : "Stop"}
                  pending={stopPhase === "pending"}
                  variant="secondary"
                  disabled={stopPhase === "pending"}
                  onClick={onStop}
                />
              )}
            </>
          }
          footer={<ClaudeStatusline task={task} />}
        />
      </div>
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
function BackgroundTasks({
  task,
  listed,
  open,
  setOpen,
}: {
  task: AgentTask;
  /** The running ones, and the one whose output is open when it ended. */
  listed: AgentBackgroundTask[];
  open: AgentBackgroundTask | null;
  setOpen: (background: AgentBackgroundTask | null) => void;
}) {
  const tx = useTx();
  const [expanded, setExpanded] = useState(false);
  const isRunning = (id: string) => (task.background ?? []).some((background) => background.id === id);
  const grouped = listed.length > 1;
  const fail = (e: unknown) =>
    notifications().notify({
      level: "error",
      title: "Couldn't stop the background task",
      body: String(e),
    });
  const rows =
    (!grouped || expanded) &&
    listed.map((background) => {
      const ended = !isRunning(background.id);
      const opened = open?.id === background.id;
      const text = (
        <>
          <Icon name={BACKGROUND_ICON[background.kind] ?? "clock"} size={12} className={styles.muted} />
          <span className={styles.backgroundText} title={background.description}>
            {background.description || background.kind}
          </span>
        </>
      );
      return (
        <Fragment key={background.id}>
          <div className={styles.backgroundTask}>
            {background.hasOutput ? (
              <button
                type="button"
                className={styles.backgroundToggle}
                aria-expanded={opened}
                onClick={() => {
                  setOpen(opened ? null : background);
                  // Another task that starts would otherwise fold the list over the output.
                  setExpanded(true);
                }}
              >
                <Icon
                  name="chevron-right"
                  size={11}
                  className={clsx(styles.activityChevron, opened && styles.activityChevronOpen)}
                />
                {text}
              </button>
            ) : (
              text
            )}
            {ended ? <T>Finished</T> : background.startedMs != null && <Elapsed since={background.startedMs} />}
            {!ended && task.capabilities?.backgroundTasks && (
              <IconButton
                icon="stop"
                title="Stop"
                size="small"
                onClick={() => void stopBackgroundTask(task.id, background.id).catch(fail)}
              />
            )}
          </div>
          {opened && <BackgroundOutput key={background.id} task={task.id} id={background.id} running={!ended} />}
        </Fragment>
      );
    });
  if (!grouped)
    return (
      <div className={styles.backgroundList} aria-label={tx("Running in the background")}>
        {rows}
      </div>
    );

  const label = tx("Background tasks · {count} running").replace(
    "{count}",
    String(listed.filter((b) => isRunning(b.id)).length),
  );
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
    <div className={clsx(styles.background, styles.backgroundList)} role="group" aria-label={label}>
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
  const waiting = task.steering ?? [];
  let currentProvider = task.provider;
  const rows = [...waiting, ...task.queue].map((q, i) => {
    const target = q.prompt.targetProvider;
    const showTarget = !!target && target !== currentProvider;
    if (target) currentProvider = target;
    return { q, i, showTarget };
  });
  return (
    <div className={styles.queue} aria-label={tx("Queued messages")}>
      {rows.map(({ q, i, showTarget }) => {
        const ask = asks?.get(q.prompt.text);
        const given = readCardMessage(q.prompt.text);
        return ask ? (
          <QueuedAskRow key={q.id} task={task} item={q} ask={ask} />
        ) : (
          <QueueRow
            key={q.id}
            task={task.id}
            item={q}
            text={given ? `${given.label} · ${given.title}` : queuedPromptText(q.prompt, roots)}
            sendKey={i === 0 ? sendKey : undefined}
            waiting={i < waiting.length}
            showTarget={showTarget}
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

function QueueRow({
  task,
  item,
  text,
  sendKey,
  waiting,
  showTarget,
}: {
  task: string;
  item: AgentQueued;
  text: string;
  sendKey?: string;
  waiting: boolean;
  showTarget: boolean;
}) {
  const t = useTx();
  const [pending, setPending] = useState(false);
  const phone = useContext(PhoneSession);
  const target = useAgents((s) =>
    showTarget
      ? (s.providers.find((p) => p.id === item.prompt.targetProvider)?.name ?? item.prompt.targetProvider)
      : null,
  );
  const prefix = [target, item.prompt.swarm ? t("Swarm") : null].filter(Boolean).join(" · ");
  const waitingLabel = t("Waiting for the agent to pick it up");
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
      {waiting ? (
        <span className={styles.queuedIcon} {...tooltipAttrs(waitingLabel, undefined, true)}>
          <Icon name="clock" size={12} className={styles.muted} label={waitingLabel} />
        </span>
      ) : (
        <Icon name={phone ? "clock" : "pause"} size={12} className={clsx(styles.muted, styles.queuedIcon)} />
      )}
      {phone && !waiting && (
        <small className={styles.muted}>
          <T>Queued</T>
        </small>
      )}
      <span className={styles.queuedText} title={text || undefined}>
        {prefix && <span className={styles.queuedPrefix}>{text ? `${prefix} · ` : prefix}</span>}
        {text || (!prefix && <T>Queued</T>)}
      </span>
      {phone ? (
        <WorkspaceActions
          icon="more"
          disabled={pending}
          title={tx("Queued message options")}
          items={[
            { label: "Send now", icon: "arrow-up", run: () => void run(sendQueuedNow) },
            ...(waiting
              ? []
              : [
                  { label: "Edit", icon: "edit", run: () => void run(editQueued) },
                  { label: "Remove", icon: "close", run: () => void run(removeQueued) },
                ]),
          ]}
        />
      ) : (
        <span className={styles.queuedActions}>
          <IconButton
            size="small"
            icon="arrow-up"
            title="Send now"
            shortcut={sendKey}
            disabled={pending}
            onClick={() => void run(sendQueuedNow)}
          />
          {!waiting && (
            <>
              <IconButton
                size="small"
                icon="edit"
                title="Edit"
                disabled={pending}
                onClick={() => void run(editQueued)}
              />
              <IconButton
                size="small"
                icon="close"
                title="Remove"
                disabled={pending}
                onClick={() => void run(removeQueued)}
              />
            </>
          )}
        </span>
      )}
    </div>
  );
}

function scheduledPrompt(task: AgentTask, composer: ComposerDraft, text: string) {
  return { targetProvider: task.provider, ...promptOf(task.id, { ...composer, text, swarm: undefined }) };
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
      clearConsumedDraft(task.id, composer);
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
      clearConsumedDraft(task.id, composer);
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
        if (prefill) clearConsumedDraft(task.id, composer);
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
