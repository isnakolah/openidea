/**
 * Which sessions want a look: one that needs the user (a question, a permission, or an
 * interrupted turn to resume or dismiss), or one that finished and hasn't been read. The title bar's session widget counts them, the Agents stripe
 * button shows the same count, and their rows in Sessions and the Agents panel carry a dot, so
 * the number always points at the chats it counts. The session the window is in never counts.
 */
import { useMemo } from "react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { isInterrupted } from "../model";
import { useAgents } from "../store";
import { useWorkItems } from "../workItemState";
import { currentWorkItem, pendingRequest } from "../workItems";

export type Attention = "needs" | "finished";

/** Why `task` wants a look, or null. */
export function attentionOf(
  task: AgentTask,
  entries: readonly AgentEntry[] | undefined,
  unread: ReadonlySet<string>,
): Attention | null {
  if (task.status === "archived") return null;
  if (task.status === "needsInput" || pendingRequest(entries) || isInterrupted(task)) return "needs";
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
): AttentionSet {
  const needs: AgentTask[] = [];
  const finished: AgentTask[] = [];
  for (const task of tasks) {
    if (task.id === current) continue;
    const why = attentionOf(task, entries.get(task.id), unread);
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

export function useAttention(): AttentionSet & { current: string | null } {
  const current = useCurrentSession();
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const unread = useAgents((s) => s.unread);
  return useMemo(
    () => ({ ...attention(tasks.values(), entries, unread, current), current }),
    [tasks, entries, unread, current],
  );
}

/** What the session widget's badge and the Agents stripe button show: every dotted row; null for none. */
export function useAttentionCount(): number | null {
  return useAttention().ids.size || null;
}
