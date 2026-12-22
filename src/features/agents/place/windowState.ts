/** The search over the agents' list: opened from the window's header, typed in the window. */
import { create } from "zustand";
import type { AgentRow } from "@/workbench/contributions";
import { matchesSession } from "../sessions/sessionsModel";
import { useAgents } from "../store";
import type { WorkItem } from "../workItems";
import { sessionOfRow } from "./keys";

export const useAgentsWindow = create<{ searching: boolean; query: string }>(() => ({ searching: false, query: "" }));

export const openAgentSearch = () => useAgentsWindow.setState({ searching: true });
export const closeAgentSearch = () => useAgentsWindow.setState({ searching: false, query: "" });

/**
 * The rows with every word of `query`: those that say it first, then the sessions of yours that
 * match by where they work (a branch, a ticket, a pull request, another session of the same work).
 */
export function matchingRows(
  rows: readonly AgentRow[],
  query: string,
  items: readonly WorkItem[] = [],
): readonly AgentRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  const { tasks } = useAgents.getState();
  const named = new Set(rows.filter((row) => words.every((word) => row.title.toLowerCase().includes(word))));
  const placed = rows.filter((row) => {
    const task = named.has(row) ? undefined : tasks.get(sessionOfRow(row.key) ?? "");
    return !!task && matchesSession(task, items, query);
  });
  return [...named, ...placed];
}
