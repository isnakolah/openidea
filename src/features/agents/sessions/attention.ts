/**
 * Which sessions want a look: one that needs the user (a question, a permission, a commit or
 * push it prepared, or an interrupted turn to resume or dismiss), or one that finished and hasn't been read. The title bar's session widget counts them, the Agents stripe
 * button shows the same count, and their rows in Sessions and the Agents panel carry a dot, so
 * the number always points at the chats it counts. The session the window is in never counts.
 */
import { useMemo } from "react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { useFollow } from "../follow/followStore";
import { isInterrupted } from "../model";
import { useAgents } from "../store";
import { useWorkItems } from "../workItemState";
import { currentWorkItem, pendingRequest } from "../workItems";

export type Attention = "needs" | "finished";

/** What a session waits for the user to do with what it prepared: commit, push, or nothing. */
export type Awaiting = "commit" | "push";

/** The tasks waiting on a commit or a push they prepared (`prepare_commit`, `prepare_push`). */
export interface AwaitingSets {
  awaitingCommit: ReadonlySet<string>;
  awaitingPush: ReadonlySet<string>;
}

/** What session `id` waits for the user to do with what it prepared, if anything. */
export function awaitingOf(id: string, sets: AwaitingSets | undefined): Awaiting | null {
  if (sets?.awaitingCommit.has(id)) return "commit";
  if (sets?.awaitingPush.has(id)) return "push";
  return null;
}

/** Each waiting task's commit or push, for the rows of Sessions and the Agents panel. */
export function awaitingMap(sets: AwaitingSets): ReadonlyMap<string, Awaiting> {
  const out = new Map<string, Awaiting>();
  for (const id of sets.awaitingPush) out.set(id, "push");
  for (const id of sets.awaitingCommit) out.set(id, "commit");
  return out;
}

/** What session `id` waits for the user to do with what it prepared, live. */
export function useAwaiting(id: string | null | undefined): Awaiting | null {
  return useAgents((s) => (id ? awaitingOf(id, s) : null));
}

/** Why `task` wants a look, or null. */
export function attentionOf(
  task: AgentTask,
  entries: readonly AgentEntry[] | undefined,
  unread: ReadonlySet<string>,
  awaiting?: AwaitingSets,
): Attention | null {
  if (task.status === "archived") return null;
  if (task.status === "needsInput" || pendingRequest(entries) || isInterrupted(task)) return "needs";
  if (awaitingOf(task.id, awaiting)) return "needs";
  if (unread.has(task.id) && task.status !== "running" && task.status !== "starting") return "finished";
  return null;
}

export interface AttentionSet {
  needs: AgentTask[];
  finished: AgentTask[];
  /** Every counted task id, for the rows' dots. */
  ids: ReadonlySet<string>;
}

/** The sessions other than `current` that want a look, by why. */
export function attention(
  tasks: Iterable<AgentTask>,
  entries: ReadonlyMap<string, readonly AgentEntry[]>,
  unread: ReadonlySet<string>,
  current: string | null,
  awaiting?: AwaitingSets,
): AttentionSet {
  const needs: AgentTask[] = [];
  const finished: AgentTask[] = [];
  for (const task of tasks) {
    if (task.id === current) continue;
    const why = attentionOf(task, entries.get(task.id), unread, awaiting);
    if (why === "needs") needs.push(task);
    else if (why === "finished") finished.push(task);
  }
  return { needs, finished, ids: new Set([...needs, ...finished].map((t) => t.id)) };
}

/** The session this window is in: the docked one, else the first of the window's work item. */
export function useCurrentSession(): string | null {
  const tasks = useAgents((s) => s.tasks);
  const docked = useAgents((s) => s.docked);
  const root = useProject((s) => s.project?.root);
  const items = useWorkItems();
  return (docked && tasks.has(docked) ? docked : currentWorkItem(items, root, docked)?.tasks[0]?.id) ?? null;
}

/**
 * The session the title bar has open: the window's, or the one Follow shows here. A chat in an
 * editor tab goes behind the files its steps open, and its marks stay at hand.
 */
export function useOpenSession(): string | null {
  const current = useCurrentSession();
  const followed = useFollow((s) => (s.open || s.active ? s.task : null));
  const known = useAgents((s) => !!followed && s.tasks.has(followed));
  const docked = useAgents((s) => s.docked);
  return known && (!docked || docked !== current) ? followed : current;
}

export function useAttention(): AttentionSet & { current: string | null } {
  const current = useCurrentSession();
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const unread = useAgents((s) => s.unread);
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  return useMemo(
    () => ({ ...attention(tasks.values(), entries, unread, current, { awaitingCommit, awaitingPush }), current }),
    [tasks, entries, unread, current, awaitingCommit, awaitingPush],
  );
}

/** What the session widget's badge and the Agents stripe button show: every dotted row; null for none. */
export function useAttentionCount(): number | null {
  return useAttention().ids.size || null;
}
