/** `agents.enqueue`: a message into the chat the user is in, queued while the agent works. */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { isVirtualUri } from "@/platform/virtualDocs";
import { documentAuthor, editorService } from "@/workbench/contributions";
import { canSend, emptyDraft, mentionOf, referenceOf } from "../composerModel";
import { SESSION_KIND, isBusy } from "../model";
import {
  HOME,
  appendToComposer,
  composerDraft,
  composerReferenceContext,
  homeProjectRoot,
  openHome,
  openTask,
  promptOf,
  startTask,
  updateComposer,
  useAgents,
} from "../store";
import { followMessage } from "./progress";
import { enqueueMessage, pickSession, type EnqueueArg, type EnqueueContext, type EnqueueResult } from "./model";

/** A message waiting in a task's queue that came from `agents.enqueue`: what it is about. */
export interface QueuedAsk {
  label: string;
  question: string;
  /** It has been seen in the task's queue (until then the backend may not have queued it yet). */
  seen: boolean;
}

/** Queued asks by task, then by the prompt text the queue holds. */
export const useQueuedAsks = create<{ byTask: ReadonlyMap<string, ReadonlyMap<string, QueuedAsk>> }>(() => ({
  byTask: new Map(),
}));

function rememberAsk(task: string, text: string, ask: QueuedAsk) {
  useQueuedAsks.setState((s) => {
    const byTask = new Map(s.byTask);
    byTask.set(task, new Map(byTask.get(task)).set(text, ask));
    return { byTask };
  });
}

function forgetAsk(task: string, text: string) {
  useQueuedAsks.setState((s) => {
    const own = s.byTask.get(task);
    if (!own?.has(text)) return s;
    const byTask = new Map(s.byTask);
    const next = new Map(own);
    next.delete(text);
    if (next.size) byTask.set(task, next);
    else byTask.delete(task);
    return { byTask };
  });
}

/**
 * Keeps the queued asks in step with the tasks' queues: an ask leaves once it has left the queue
 * (sent or removed), or when its task is idle without ever having queued it (it was sent at once).
 */
export function pruneQueuedAsks(tasks: ReadonlyMap<string, AgentTask>) {
  const { byTask } = useQueuedAsks.getState();
  if (!byTask.size) return;
  let changed = false;
  const next = new Map<string, ReadonlyMap<string, QueuedAsk>>();
  for (const [id, asks] of byTask) {
    const task = tasks.get(id);
    const queued = new Set(task?.queue.map((q) => q.prompt.text) ?? []);
    const kept = new Map<string, QueuedAsk>();
    for (const [text, ask] of asks) {
      if (queued.has(text)) {
        kept.set(text, ask.seen ? ask : { ...ask, seen: true });
        if (!ask.seen) changed = true;
      } else if (!ask.seen && task && isBusy(task.status)) kept.set(text, ask);
      else changed = true;
    }
    if (kept.size) next.set(id, kept);
  }
  if (changed) useQueuedAsks.setState({ byTask: next });
}

/** Tasks shown in an editor tab or docked in the Agent panel. */
function openTasks(): Set<string> {
  const s = useAgents.getState();
  const open = new Set<string>();
  for (const tab of editorService().openTabs?.() ?? []) {
    if (tab.input.kind !== SESSION_KIND) continue;
    const task = (tab.input.data as { task?: unknown } | undefined)?.task;
    if (typeof task === "string") open.add(task);
  }
  if (s.sessionLocation === "toolWindow" && s.docked) open.add(s.docked);
  return open;
}

/** The task the next enqueued message goes to (null: a new one), as `enqueue` picks it. */
export function enqueueDestination(preferPath?: string): { taskId: string | null; open: Set<string> } {
  const s = useAgents.getState();
  const { key } = composerReferenceContext();
  const open = openTasks();
  const taskId = pickSession(
    {
      tasks: s.tasks,
      active: key === HOME ? null : key,
      open,
      changes: s.changes,
      turnChanges: s.turnChanges,
      entries: s.entries,
      author: documentAuthor,
    },
    preferPath,
  );
  return { taskId, open };
}

/** `@path:lines` for a context with a file, relative to the task's folder like the composer writes it. */
function mentionFor(task: AgentTask | null) {
  const project = useProject.getState().project;
  const root = (task ? task.cwd : homeProjectRoot()) ?? "";
  const roots = {
    root,
    projectRoot: (task ? (task.projectRoot ?? project?.root) : null) ?? root,
    members: project?.workspace?.projects,
  };
  return (c: EnqueueContext): string | null => {
    if (!c.path || isVirtualUri(c.path)) return null;
    const lines = c.startLine ? { from: c.startLine, to: c.endLine ?? c.startLine } : undefined;
    const ref = root ? referenceOf(roots, c.path) : null;
    return mentionOf(ref?.rel ?? c.path, lines);
  };
}

/**
 * No session to send to: a new one starts with the message, from the New Task page. A draft the
 * user is writing there is kept: the message is added to it, to review and send, as Send to
 * Agent does.
 */
async function startWith(message: string): Promise<EnqueueResult> {
  if (canSend(composerDraft(HOME))) {
    appendToComposer(() => message);
    return { taskId: null, queued: false };
  }
  updateComposer(HOME, { ...emptyDraft(), text: message });
  try {
    await startTask();
  } finally {
    // Not started (no agent, a model to choose): the message waits on the New Task page.
    if (composerDraft(HOME).text === message) openHome();
  }
  const started = composerDraft(HOME).text !== message;
  return { taskId: started ? useAgents.getState().lastTask : null, queued: false };
}

/**
 * Sends `arg` into the chat the user is in (or the open session that wrote
 * `preferSessionForPath`). While its agent works the backend queues it, and the chat shows it as
 * queued with its context until the step ends.
 */
export async function enqueue(arg: EnqueueArg): Promise<EnqueueResult> {
  const context = arg.context ?? [];
  const { tasks } = useAgents.getState();
  const { taskId: picked, open } = enqueueDestination(arg.preferSessionForPath);
  const asked = arg.task ? tasks.get(arg.task) : undefined;
  const taskId = asked && asked.status !== "archived" ? asked.id : picked;
  const task = taskId ? (tasks.get(taskId) ?? null) : null;
  const message = enqueueMessage(arg.text, context, mentionFor(task));
  if (!message) return { taskId, queued: false };
  const follow = arg.onProgress && (await followMessage(task?.id ?? null, message, arg.onProgress));
  if (!task) {
    const started = await startWith(message);
    if (started.taskId) follow?.(started.taskId);
    return started;
  }
  const queued = isBusy(task.status);
  if (queued)
    rememberAsk(task.id, message, {
      label: context.map((c) => c.label).join(", "),
      question: arg.text.trim(),
      seen: false,
    });
  try {
    await call(commands.agentPrompt(task.id, promptOf(task.id, { ...emptyDraft(), text: message }), false));
  } catch (e) {
    forgetAsk(task.id, message);
    throw e;
  }
  follow?.(task.id);
  if (!open.has(task.id)) openTask(task.id, { focus: false });
  return { taskId: task.id, queued };
}

/** A message to an existing task: sent now, or queued by the backend until the current step ends. */
export async function sendToTask(taskId: string, text: string): Promise<void> {
  await call(commands.agentPrompt(taskId, promptOf(taskId, { ...emptyDraft(), text }), false));
}
