/** Which of a task's changed files the user has opened the diff of, as they were then. */
import type { AgentChange, AgentEntry } from "@/bindings";
import { create } from "zustand";

/** Task id → path → the change it was reviewed as. */
export const useReviewed = create<{
  byTask: ReadonlyMap<string, ReadonlyMap<string, string>>;
}>(() => ({
  byTask: new Map(),
}));

/** How many times each file was edited in the conversation: an edit that keeps the line counts still counts. */
export function editCounts(entries: readonly AgentEntry[] | null): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const e of entries ?? []) {
    if (e.type !== "tool" || e.status !== "completed") continue;
    for (const d of e.diffs) counts.set(d.path, (counts.get(d.path) ?? 0) + 1);
  }
  return counts;
}

/** Names a change: a file edited again after it was reviewed has another one. */
export const changeSignature = (change: AgentChange, edits: ReadonlyMap<string, number>) =>
  `${change.kind}:${change.added}:${change.removed}:${edits.get(change.path) ?? 0}`;

export function markReviewed(task: string, path: string, signature: string) {
  useReviewed.setState((s) => ({
    byTask: new Map(s.byTask).set(task, new Map(s.byTask.get(task)).set(path, signature)),
  }));
}
