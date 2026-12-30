import { commands, type AgentTask, type AgentWorkStatus } from "@/bindings";
import { writeClipboardText } from "@/platform/clipboard";
import { call } from "@/platform/ipc";
import { useFormFactor } from "@/platform/formFactor";
import { executeActionFrom, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import type { MenuItem } from "@/ui";
import { showError } from "@/workbench/messages";
import { pickItems, promptInput } from "@/workbench/inputDialogs";
import {
  canForkTask,
  CHANGES_KIND,
  changesKey,
  COMPARE_KIND,
  isBusy,
  isInterrupted,
  isWaitingForNetwork,
  REGISTRY_PAGE,
  SESSION_KIND,
  SWARM_PAGE,
} from "./model";
import {
  archiveTask,
  dismissInterruptedTask,
  refreshSession,
  renameComparison,
  resumeAllInterrupted,
  resumeTask,
  unarchiveTask,
  deleteTask,
  forkTask,
  loadEntries,
  openComparison,
  openTask,
  renameTask,
  setTasksUnread,
  showImportSessions,
  stopTask,
  useAgents,
  updateComposer,
  focusComposer,
} from "./store";
import { removeWorktree } from "./sessions/removeWorktree";
import { openMergeBack } from "./sessions/mergeBackState";
import { focusedSession, inputSession, onSessionFocusChange, taskInFocus } from "./sessionFocus";
import { confirmDeleteTasks } from "./deleteTasksDialog";
import { focusedTaskListSelection, lastFocusedTaskListSelection, onTaskListSelectionChange } from "./taskListFocus";
import { clearContext, setContext } from "@/platform/context";
import { maybeEditorService, notifications, useAgentPlace, useAgentRevision } from "@/workbench/contributions";
import { collectBatchTasks, comparisonBatchIdFromKey } from "./compareModel";
import { defaultAutomationsBackend, openAutomations, refreshAutomations, useAutomations } from "./automationsModel";
import { useTaskListOptions } from "./taskListOptions";

/**
 * The Agents window's More menu: what the sources of its rows add, then what looks after the
 * sessions of the project (automations, usage, observability, limits, importing, settings).
 * On a phone it also sorts the task list.
 */
export function useAgentsHeaderMenu(): MenuItem[] {
  const runFilter = useAutomations((s) => s.automatedRunFilter);
  const sortBy = useTaskListOptions((s) => s.sortBy);
  const phone = useFormFactor((s) => s.formFactor === "phone");
  const docked = useAgents((s) => s.docked);
  const sources = useAgentPlace((s) => s.sources);
  useAgentRevision();
  const theirs = phone ? [] : sources.map((s) => s.more?.() ?? []).filter((items) => items.length > 0);
  return [
    ...theirs.flatMap((items): MenuItem[] => [...items, { kind: "separator" }]),
    {
      kind: "action",
      action: "agents.automations",
      label: "Automations…",
      icon: "clock",
    },
    ...(docked && !phone
      ? ([
          { kind: "action", action: "agents.showUsage", arg: docked, icon: "toolwindow-profiler" },
        ] satisfies MenuItem[])
      : []),
    {
      kind: "action",
      action: "agents.openObservability",
      label: "Observability…",
      icon: "toolwindow-profiler",
    },
    {
      kind: "item",
      id: "automated-runs-filter",
      label: "Automated Runs",
      submenu: [
        {
          kind: "action",
          action: "agents.automatedRunsAttention",
          label: "Latest & Active",
          icon: "",
          checked: runFilter === "attention",
        },
        {
          kind: "action",
          action: "agents.automatedRunsAll",
          label: "Show All",
          icon: "",
          checked: runFilter === "all",
        },
        {
          kind: "action",
          action: "agents.automatedRunsHidden",
          label: "Hide All",
          icon: "",
          checked: runFilter === "hidden",
        },
      ],
    },
    // Sort By is the phone list's; the desktop Sessions list keeps its recency order.
    ...(phone
      ? ([
          {
            kind: "item",
            id: "sort-tasks",
            label: "Sort By",
            submenu: [
              {
                kind: "action",
                action: "agents.sortByCreated",
                label: "Created",
                icon: "",
                checked: sortBy === "created",
              },
              {
                kind: "action",
                action: "agents.sortByUpdated",
                label: "Updated",
                icon: "",
                checked: sortBy === "updated",
              },
            ],
          },
        ] satisfies MenuItem[])
      : []),
    { kind: "separator" },
    { kind: "action", action: "agents.importSessions", icon: "download" },
    ...(phone
      ? []
      : ([
          { kind: "separator" },
          { kind: "action", action: "file.settings", arg: SWARM_PAGE, label: "Swarm Settings", icon: "swarm" },
          { kind: "action", action: "file.settings", arg: REGISTRY_PAGE, label: "Agent Settings", icon: "settings" },
        ] satisfies MenuItem[])),
  ];
}

export const canArchive = (task: AgentTask) => !isBusy(task.status) && task.status !== "archived";

function resolveTasks(arg: unknown): AgentTask[] {
  if (arg == null) {
    const listed = focusedTaskListSelection();
    const viewed = taskInFocus(useAgents.getState().docked);
    arg = listed.length ? listed : viewed ? [viewed] : [];
  }
  if (!Array.isArray(arg)) return [];
  return [...new Set(arg)].flatMap((id: unknown) => {
    const task = typeof id === "string" ? useAgents.getState().tasks.get(id) : undefined;
    return task ? [task] : [];
  });
}

/** The session Merge Back is for: the one asked for or in focus, else the one this window's folder is the worktree of. */
function mergeBackTask(arg: unknown): AgentTask | undefined {
  const picked = resolveTasks(arg == null ? null : [arg])[0];
  if (picked) return picked.isolation === "worktree" ? picked : undefined;
  const root = useProject.getState().project?.root;
  return [...useAgents.getState().tasks.values()].find((t) => t.isolation === "worktree" && t.cwd === root);
}

async function runTasks(tasks: AgentTask[], run: (task: AgentTask) => Promise<unknown>, title: string) {
  const errors: string[] = [];
  for (const task of tasks) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- archive/unarchive/delete mutate shared task and worktree state one task at a time
      await run(task);
    } catch (error) {
      errors.push(`${task.title}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (errors.length) await showError(title, errors.join("\n"));
}

async function confirmDelete(tasks: AgentTask[]) {
  if (!tasks.length) return;
  const r = await confirmDeleteTasks(tasks);
  if (r)
    await runTasks(
      tasks,
      (t) => deleteTask(t.id, t.isolation === "worktree" && r.removeWorktree, r.deleteSession),
      tx("Cannot delete agent tasks"),
    );
}

/** Persists a session's name. A blank name restores the automatic title. */
export async function commitSessionTitle(taskId: string, title: string): Promise<void> {
  try {
    await renameTask(taskId, title);
  } catch (e: unknown) {
    await showError(tx("Couldn't rename the task"), String(e));
  }
}

/** Persists a model comparison's name across its attempts and judge. A blank name restores the automatic title. */
export async function commitComparisonTitle(batchId: string, title: string): Promise<void> {
  try {
    await renameComparison(batchId, title);
  } catch (e: unknown) {
    await showError(tx("Couldn't rename the model comparison"), String(e));
  }
}

/** Marks the tasks unread, or read when they all are unread already. */
function unreadMenu(ids: string[]): MenuItem[] {
  const unread = useAgents.getState().unread;
  const allUnread = ids.every((id) => unread.has(id));
  return [
    {
      kind: "action",
      action: allUnread ? "agents.markTasksRead" : "agents.markTasksUnread",
      label: allUnread ? "Mark as Read" : "Mark as Unread",
      icon: "",
      arg: ids,
    },
  ];
}

export const taskActions: Action[] = [
  {
    id: "agents.stopThisTurn",
    title: "Stop This Turn",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      if (typeof arg !== "string" || !useAgents.getState().tasks.has(arg)) return;
      try {
        await stopTask(arg);
      } catch (error) {
        showError(tx("Couldn't stop the turn"), String(error));
      }
    },
  },
  {
    id: "agents.chooseReplyAgent",
    title: "Choose Agent for Next Message",
    category: "Agents",
    when: "agentInputAvailable",
    run: async ({ arg }) => {
      const state = useAgents.getState();
      const selection = arg as { task?: string; provider?: string } | undefined;
      const task = state.tasks.get(selection?.task ?? inputSession()?.taskId ?? "");
      if (!task || task.status === "archived") return;
      const available = state.providers.filter(
        (p) => p.installed && (p.id === task.provider || !state.hiddenProviders.includes(p.id)),
      );
      const provider =
        selection?.provider ??
        (
          await pickItems({
            title: "Choose Agent for Next Message",
            multiple: false,
            items: available.map((p) => ({ key: p.id, label: p.name })),
          })
        )?.[0];
      if (!available.some((p) => p.id === provider)) return;
      if (state.composers.get(task.id)?.targetProvider !== provider)
        updateComposer(task.id, {
          targetProvider: provider,
          targetConfig: undefined,
        });
      focusComposer(task.id);
    },
  },
  {
    id: "agents.importSessions",
    title: "Import Sessions…",
    category: "Agents",
    icon: "download",
    when: "projectOpen",
    keywords: ["import", "other apps", "claude", "codex", "history", "transcript"],
    run: showImportSessions,
  },
  {
    id: "agents.retryConversation",
    title: "Retry Loading Conversation",
    category: "Agents",
    hidden: true,
    run: ({ arg }) => {
      const request = arg as { task?: unknown; subagent?: unknown } | null;
      if (typeof request?.task === "string" && (request.subagent == null || typeof request.subagent === "string"))
        return loadEntries(request.task, request.subagent ?? null);
    },
  },
  {
    id: "agents.openTask",
    title: "Open Agent Task",
    category: "Agents",
    hidden: true,
    run: ({ arg }) => {
      if (typeof arg === "string") openTask(arg);
      // `{ task, focus: false }` shows the session without taking the keyboard from where it is.
      else if (arg && typeof arg === "object" && typeof (arg as { task?: unknown }).task === "string") {
        const { task, focus } = arg as { task: string; focus?: unknown };
        openTask(task, { focus: focus !== false });
      }
    },
  },
  // Where a session shows is no longer a choice: these ids stay for what already calls them.
  ...["agents.openTaskInEditor", "agents.dockTask"].map((id): Action => ({
    id,
    title: "Open Agent Task",
    category: "Agents",
    hidden: true,
    run: ({ arg }) => {
      if (typeof arg === "string") openTask(arg);
    },
  })),
  {
    id: "agents.refreshSession",
    title: "Refresh Imported Session",
    category: "Agents",
    icon: "refresh",
    enabled: ({ ctx, arg }) => canRefreshSession(resolveSingleTask(arg, ctx)),
    run: async ({ ctx, arg }) => {
      const task = resolveSingleTask(arg, ctx);
      if (!canRefreshSession(task)) return;
      await refreshSession(task.id);
    },
  },
  {
    id: "agents.exportMarkdown",
    title: "Export Conversation as Markdown…",
    description: "Saves the conversation's prompts, replies and tool calls to a Markdown file on this machine.",
    category: "Agents",
    icon: "export",
    when: "formFactor != 'phone'",
    keywords: ["export", "markdown", "save", "transcript", "chat", "md"],
    enabled: ({ ctx, arg }) => resolveSingleTask(arg, ctx) !== null,
    run: async ({ ctx, arg }) => {
      const task = resolveSingleTask(arg, ctx);
      if (task) await (await import("./exportMarkdown")).exportTaskAsMarkdown(task);
    },
  },
  {
    id: "agents.copySessionId",
    title: "Copy Agent Session ID",
    description: "Copies the agent's own id for the session, for resuming it in the agent's CLI.",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const task = resolveTasks([arg])[0];
      if (!task) return;
      try {
        const text = await call(commands.agentSessionId(task.id));
        if (!text) {
          notifications().notify({ level: "info", title: tx("The agent has not started this session yet") });
          return;
        }
        await writeClipboardText(text);
        void executeActionFrom("menu", "editor.showHint", { text: tx`Copied ${text}` });
      } catch (e) {
        notifications().notify({ level: "error", title: tx("Cannot copy the session ID"), body: String(e) });
      }
    },
  },
  {
    id: "agents.renameTask",
    title: "Rename Agent Task",
    category: "Agents",
    hidden: true,
    keyWhen: "agentSessionFocus || agentTaskListFocus",
    run: async ({ arg }) => {
      const task = resolveTasks([arg])[0];
      if (!task) return;
      const title = await promptInput({
        title: "Rename Agent Task",
        label: "Name",
        initial: task.title,
        okLabel: "Rename",
      });
      if (title !== null) await commitSessionTitle(task.id, title);
    },
  },
  {
    id: "agents.stopTask",
    title: "Stop Agent Session",
    description: "Stops the agent session with the focus (the Agents panel or a chat tab).",
    category: "Agents",
    icon: "stop",
    when: "projectOpen",
    keyWhen: "agentSessionFocus",
    run: ({ arg }) => {
      const task = resolveTasks(arg == null ? null : [arg])[0];
      if (task && isBusy(task.status)) return stopTask(task.id);
    },
  },
  {
    id: "agents.forkTask",
    title: "Fork Agent Task",
    category: "Agents",
    hidden: true,
    run: ({ arg }) => {
      const task = resolveTasks([arg])[0];
      if (task && canForkTask(task))
        return forkTask(task.id, null).catch((e: unknown) => showError(tx("Couldn't fork the task"), String(e)));
    },
  },
  {
    id: "agents.mergeBack",
    title: "Merge Back Worktree",
    description:
      "Lands the session's worktree branch on a branch of the main checkout, or checks it out there, then removes the worktree.",
    category: "Agents",
    when: "projectOpen",
    run: ({ arg }) => {
      const task = mergeBackTask(arg);
      if (!task) {
        notifications().notify({
          level: "info",
          title: tx("No session worktree to merge back"),
        });
        return;
      }
      openTask(task.id);
      openMergeBack(task.id);
    },
  },
  {
    id: "agents.removeWorktree",
    title: "Remove Session Worktree…",
    description: "Deletes the session's worktree folder and keeps the session to resume later.",
    category: "Agents",
    when: "projectOpen",
    run: ({ arg }) => {
      const task = resolveTasks(arg == null ? null : [arg])[0];
      if (task && task.isolation === "worktree") return removeWorktree(task);
    },
  },
  {
    id: "agents.resumeTasks",
    title: "Resume Interrupted Agent Tasks",
    category: "Agents",
    hidden: true,
    run: ({ arg }) =>
      runTasks(
        resolveTasks(arg).filter((task) => isInterrupted(task) || isWaitingForNetwork(task)),
        (task) => resumeTask(task.id),
        tx("Couldn't resume agent tasks"),
      ),
  },
  {
    id: "agents.resumeAllInterrupted",
    title: "Resume All Interrupted Tasks",
    category: "Agents",
    icon: "agent-resume",
    when: "projectOpen",
    keywords: ["resume", "continue", "interrupted", "recover"],
    run: async () => {
      await resumeAllInterrupted().catch((e: unknown) =>
        showError(tx("Couldn't resume agent tasks"), e instanceof Error ? e.message : String(e)),
      );
    },
  },
  {
    id: "agents.dismissInterrupted",
    title: "Dismiss Interrupted State",
    category: "Agents",
    hidden: true,
    run: ({ arg }) =>
      runTasks(
        resolveTasks(arg).filter(isInterrupted),
        (task) => dismissInterruptedTask(task.id),
        tx("Couldn't update agent tasks"),
      ),
  },
  {
    id: "agents.archiveTasks",
    title: "Archive Agent Tasks",
    category: "Agents",
    hidden: true,
    // Without an argument the shortcut archives the task list's selection.
    keyWhen: "agentTaskListFocus",
    run: ({ arg }) =>
      runTasks(resolveTasks(arg).filter(canArchive), (task) => archiveTask(task.id), tx("Cannot archive agent tasks")),
  },
  {
    id: "agents.unarchiveTasks",
    title: "Unarchive Agent Tasks",
    category: "Agents",
    hidden: true,
    run: ({ arg }) =>
      runTasks(
        resolveTasks(arg).filter((task) => task.status === "archived"),
        (task) => unarchiveTask(task.id),
        tx("Cannot unarchive agent tasks"),
      ),
  },
  {
    id: "agents.deleteTasks",
    title: "Delete Agent Tasks",
    category: "Agents",
    hidden: true,
    // Without an argument the shortcut deletes the task list's selection.
    keyWhen: "agentTaskListFocus",
    run: ({ arg }) => confirmDelete(resolveTasks(arg)),
  },
  {
    id: "agents.markTasksUnread",
    title: "Mark Agent Tasks as Unread",
    category: "Agents",
    hidden: true,
    run: ({ arg }) =>
      setTasksUnread(
        resolveTasks(arg).map((task) => task.id),
        true,
      ),
  },
  {
    id: "agents.markTasksRead",
    title: "Mark Agent Tasks as Read",
    category: "Agents",
    hidden: true,
    run: ({ arg }) =>
      setTasksUnread(
        resolveTasks(arg).map((task) => task.id),
        false,
      ),
  },
  {
    id: "agents.openComparison",
    title: "Open Model Comparison",
    category: "Agents",
    icon: "scale",
    when: "projectOpen && agentComparisonAvailable",
    run: ({ arg }) => {
      const batchId = typeof arg === "string" && arg ? arg : activeComparisonBatchId();
      if (batchId) openComparison(batchId);
    },
  },
  {
    id: "agents.renameComparison",
    title: "Rename Model Comparison",
    category: "Agents",
    icon: "edit",
    enabled: ({ ctx, arg }) =>
      (typeof arg === "string" && arg.length > 0) || (Boolean(ctx.projectOpen) && activeComparisonBatchId() !== null),
    run: async ({ arg }) => {
      const batchId = typeof arg === "string" && arg ? arg : activeComparisonBatchId();
      if (!batchId) return;
      const {
        attempts,
        judge,
        title: currentTitle,
      } = collectBatchTasks(useAgents.getState().tasks.values(), batchId, true);
      if (attempts.length === 0 && !judge) return;
      // Matches `agents.renameTask`: dialog requires a non-blank name, while inline tab rename accepts blank to restore.
      const title = await promptInput({
        title: "Rename Model Comparison",
        label: "Name",
        initial: currentTitle,
        okLabel: "Rename",
      });
      if (title !== null) await commitComparisonTitle(batchId, title);
    },
  },
];

function canRefreshSession(task: AgentTask | null): task is AgentTask {
  if (!task?.imported || task.status !== "ready") return false;
  // The local prompt can reach the transcript before the task update.
  return !useAgents
    .getState()
    .entries.get(task.id)
    ?.some((e) => e.type === "user" && e.sentMs != null);
}

/** Resolves the single task, from an explicit argument, the focused task list, or the active session. */
function resolveSingleTask(arg: unknown, ctx?: Record<string, unknown>): AgentTask | null {
  const tasks = useAgents.getState().tasks;
  if (typeof arg === "string") return tasks.get(arg) ?? null;
  if (Array.isArray(arg)) {
    return arg.length === 1 && typeof arg[0] === "string" ? (tasks.get(arg[0]) ?? null) : null;
  }
  if (arg != null) return null;
  const listKeys = ctx?.agentTaskListFocus ? lastFocusedTaskListSelection() : focusedTaskListSelection();
  if (listKeys.length > 0) return listKeys.length === 1 ? (tasks.get(listKeys[0]!) ?? null) : null;
  const focusedId = focusedSession()?.taskId;
  if (focusedId) return tasks.get(focusedId) ?? null;
  const activeInput = maybeEditorService()?.activeInput?.();
  if (activeInput?.kind === SESSION_KIND) {
    const taskId = (activeInput.data as { task?: string } | undefined)?.task;
    if (taskId) return tasks.get(taskId) ?? null;
  }
  const fallbackId = inputSession()?.taskId ?? useAgents.getState().docked;
  return fallbackId ? (tasks.get(fallbackId) ?? null) : null;
}

/** Resolves the comparison `batchId` associated with the focused task list selection or active task view. */
export function activeComparisonBatchId(): string | null {
  const tasks = useAgents.getState().tasks;
  const listKeys = focusedTaskListSelection();
  if (listKeys.length > 0) {
    const batchIds = new Set<string>();
    for (const key of listKeys) {
      const rowBatch = comparisonBatchIdFromKey(key);
      if (rowBatch) {
        batchIds.add(rowBatch);
      } else {
        const bid = tasks.get(key)?.batch?.id;
        if (bid) batchIds.add(bid);
      }
    }
    if (batchIds.size === 1) return [...batchIds][0]!;
  }
  const activeInput = maybeEditorService()?.activeInput?.();
  if (activeInput?.kind === COMPARE_KIND) {
    const bid = (activeInput.data as { batchId?: string } | undefined)?.batchId;
    if (bid) return bid;
  }
  if (activeInput?.kind === SESSION_KIND || activeInput?.kind === CHANGES_KIND) {
    const taskId = (activeInput.data as { task?: string } | undefined)?.task;
    const bid = taskId ? tasks.get(taskId)?.batch?.id : undefined;
    if (bid) return bid;
  }
  const focusedId = focusedSession()?.taskId ?? inputSession()?.taskId ?? useAgents.getState().docked;
  if (focusedId) {
    const bid = tasks.get(focusedId)?.batch?.id;
    if (bid) return bid;
  }
  return null;
}

/** Keeps the `agentComparisonAvailable` context key synchronized with the active task / selection. */
export function trackComparisonAvailability(): () => void {
  const update = () => setContext("agentComparisonAvailable", activeComparisonBatchId() !== null);
  update();
  const unsubStore = useAgents.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks || s.docked !== prev.docked) update();
  });
  const unsubEditor = maybeEditorService()?.onActiveInputChange?.(update) ?? (() => {});
  const unsubFocus = onSessionFocusChange(update);
  const unsubList = onTaskListSelectionChange(update);
  return () => {
    unsubStore();
    unsubEditor();
    unsubFocus();
    unsubList();
    clearContext("agentComparisonAvailable");
  };
}

/** What a caller adds to the session menu around the actions every session list shares. */
export interface TaskMenuExtras {
  /** First rows: how this list opens the session (Sessions: Switch to Session, Open Chat Only). */
  open?: MenuItem[];
  /** After Rename… and Mark as Read/Unread (Sessions: the workflow's Tag and Group under Ticket). */
  organize?: MenuItem[];
  /** The single task's work status, when the list knows it: hides Remove Worktree… once it is gone. */
  status?: AgentWorkStatus;
  comparisonBatchId?: string;
  /** The phone's own rows (Show Changes…), after the task's actions. */
  phoneActions?: MenuItem[];
}

const section = (items: MenuItem[]): MenuItem[] => (items.length ? [...items, { kind: "separator" }] : []);

/**
 * The session menu of the Agents panel's rows, a chat's header and Sessions' rows: one builder,
 * so the lists offer the same actions under the same ids and shortcuts. `below` lists the tasks
 * under a single selected one in its section, for Archive All Below.
 */
export function taskMenu(tasks: AgentTask[], below: AgentTask[] = [], extras: TaskMenuExtras = {}): MenuItem[] {
  if (!tasks.length) return [];
  const ids = tasks.map((task) => task.id);
  const task = tasks[0]!;
  const multiple = tasks.length > 1;
  const archived = tasks.filter((task) => task.status === "archived").length;
  const interrupted = tasks.filter(isInterrupted);
  const archivable = tasks.filter(canArchive).length;
  const archivableBelow = multiple ? [] : below.filter(canArchive);
  const parentAutomation =
    !multiple && task.automation
      ? useAutomations.getState().snapshot.automations.find((a) => a.id === task.automation!.automationId)
      : undefined;
  const worktree =
    !multiple && task.isolation === "worktree" && !extras.status?.worktreeRemoved && task.status !== "archived";
  const firstBatchId = task.batch?.id;
  const sharedBatchId = firstBatchId && tasks.every((t) => t.batch?.id === firstBatchId) ? firstBatchId : undefined;
  const comparisonBatchId = extras.comparisonBatchId;
  const renameBatchId = comparisonBatchId ?? (multiple ? sharedBatchId : undefined);
  return [
    ...section(extras.open ?? []),
    ...(!comparisonBatchId && sharedBatchId
      ? ([
          {
            kind: "item",
            id: "comparison:open",
            label: "Open Model Comparison",
            icon: "scale",
            run: () => openComparison(sharedBatchId),
          },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    ...(!multiple && isBusy(task.status)
      ? ([
          {
            kind: "action",
            action: "agents.stopTask",
            label: "Stop",
            icon: "stop",
            arg: task.id,
          },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    ...(interrupted.length
      ? ([
          {
            kind: "action",
            action: "agents.resumeTasks",
            label: multiple ? tx`Resume (${interrupted.length})` : "Resume",
            icon: "agent-resume",
            arg: interrupted.map((t) => t.id),
          },
          {
            kind: "action",
            action: "agents.dismissInterrupted",
            label: "Dismiss Interrupted State",
            icon: "close",
            arg: interrupted.map((t) => t.id),
          },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    ...(parentAutomation
      ? ([
          {
            kind: "item",
            id: "automation:open",
            label: "Open Automation",
            icon: "clock",
            run: () => openAutomations({ automationId: parentAutomation.id }),
          },
          {
            kind: "item",
            id: "automation:toggle",
            label: parentAutomation.enabled ? "Pause Schedule" : "Resume Schedule",
            icon: parentAutomation.enabled ? "pause" : "resume",
            run: () =>
              void defaultAutomationsBackend
                .setEnabled(parentAutomation.id, !parentAutomation.enabled)
                .then(() => refreshAutomations())
                .catch((e: unknown) => showError(tx("Couldn't update automation"), String(e))),
          },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    ...(renameBatchId
      ? ([
          {
            kind: "action",
            action: "agents.renameComparison",
            label: "Rename…",
            icon: "edit",
            arg: renameBatchId,
          },
        ] satisfies MenuItem[])
      : !multiple
        ? ([
            { kind: "action", action: "agents.renameTask", label: "Rename…", icon: "edit", arg: task.id },
            { kind: "action", action: "agents.copySessionId", label: "Copy Session ID", icon: "copy", arg: task.id },
          ] satisfies MenuItem[])
        : []),
    ...(!multiple && canRefreshSession(task)
      ? ([{ kind: "action", action: "agents.refreshSession", icon: "refresh", arg: task.id }] satisfies MenuItem[])
      : []),
    ...unreadMenu(ids),
    ...(extras.organize?.length ? ([{ kind: "separator" }, ...extras.organize] satisfies MenuItem[]) : []),
    ...(!multiple && task.capabilities?.fork && task.status !== "archived"
      ? ([
          { kind: "separator" },
          {
            kind: "action",
            action: "agents.forkTask",
            label: "Fork",
            icon: "branch",
            arg: task.id,
            disabled: !canForkTask(task),
          },
        ] satisfies MenuItem[])
      : []),
    ...(!multiple && !extras.phoneActions
      ? ([
          {
            kind: "item",
            id: "changes:open",
            label: "Show Changes",
            icon: "diff",
            run: () =>
              void maybeEditorService()?.openInput(
                { kind: CHANGES_KIND, key: changesKey(task.id), data: { task: task.id } },
                { focus: true },
              ),
          },
          ...(!comparisonBatchId
            ? ([
                {
                  kind: "action",
                  action: "agents.exportMarkdown",
                  label: "Export as Markdown…",
                  icon: "export",
                  arg: task.id,
                },
              ] satisfies MenuItem[])
            : []),
        ] satisfies MenuItem[])
      : []),
    ...(worktree
      ? ([
          { kind: "separator" },
          {
            kind: "action",
            action: "agents.mergeBack",
            label: "Merge Back…",
            icon: null,
            arg: task.id,
            disabled: !task.branch || isBusy(task.status),
          },
          {
            kind: "action",
            action: "agents.removeWorktree",
            label: "Remove Worktree…",
            icon: null,
            arg: task.id,
            disabled: isBusy(task.status),
          },
        ] satisfies MenuItem[])
      : []),
    ...(extras.phoneActions ?? []),
    { kind: "separator" },
    ...(archived
      ? ([
          {
            kind: "action",
            action: "agents.unarchiveTasks",
            label: multiple ? tx`Unarchive (${archived})` : "Unarchive",
            arg: ids,
          },
        ] satisfies MenuItem[])
      : []),
    ...(!extras.phoneActions || archivable
      ? ([
          {
            kind: "action",
            action: "agents.archiveTasks",
            label: multiple ? tx`Archive (${archivable})` : "Archive",
            icon: "archive",
            arg: ids,
            disabled: !archivable,
          },
        ] satisfies MenuItem[])
      : []),
    ...(archivableBelow.length
      ? ([
          {
            kind: "item",
            id: "archive-below",
            label: "Archive All Below",
            icon: "archive",
            run: () =>
              void executeActionFrom(
                "menu",
                "agents.archiveTasks",
                archivableBelow.map((t) => t.id),
              ),
          },
        ] satisfies MenuItem[])
      : []),
    {
      kind: "action",
      action: "agents.deleteTasks",
      label: multiple ? tx`Delete (${tasks.length})…` : "Delete…",
      arg: ids,
    },
  ];
}
