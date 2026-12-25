import { useMemo } from "react";
import type { AgentTask } from "@/bindings";
import { automatedTaskVisible, latestAutomatedTaskIds, useAutomations } from "./automationsModel";
import { groupTasks } from "./model";
import { useAgents, useListedTasks } from "./storeState";
import { swarmListTasks, useSwarms } from "./swarm";
import { useTaskListOptions } from "./taskListOptions";
import { matchTask } from "./taskSearch";
import { isWorktreeSession } from "./worktreePath";

/** Swarm members by their coordinator's task, and the ids that list under one. */
export function membersByCoordinator(tasks: Iterable<AgentTask>) {
  const all = [...tasks];
  const coordinators = new Map<string, string>();
  for (const t of all) if (t.swarm?.member === "coordinator") coordinators.set(t.swarm.swarmId, t.id);
  const byCoordinator = new Map<string, AgentTask[]>();
  const nested = new Set<string>();
  for (const t of all) {
    const coordinator = t.swarm && t.swarm.member !== "coordinator" ? coordinators.get(t.swarm.swarmId) : undefined;
    if (!coordinator) continue;
    nested.add(t.id);
    byCoordinator.set(coordinator, [...(byCoordinator.get(coordinator) ?? []), t]);
  }
  for (const list of byCoordinator.values()) list.sort((a, b) => (a.createdMs ?? 0) - (b.createdMs ?? 0));
  return { byCoordinator, nested };
}

/** The phone list's status groups. */
// Status groups only; upstream's pinned and custom sections are left out (O1).
export function useTaskList(query: string, phoneBranch?: string | null, phoneRoot?: string | null) {
  const taskRecords = useListedTasks();
  const providers = useAgents((s) => (phoneBranch === undefined ? undefined : s.providers));
  const swarms = useSwarms((s) => s.swarms);
  const tasks = useMemo(() => swarmListTasks(taskRecords, swarms), [taskRecords, swarms]);
  const unread = useAgents((s) => s.unread);
  const sortBy = useTaskListOptions((s) => s.sortBy);
  const automatedRunFilter = useAutomations((s) => s.automatedRunFilter);
  // While searching: the matching tasks of every section, collapsed ones included; empty sections go.
  const matches = useMemo(() => {
    if (!query.trim()) return null;
    const found = new Map<string, number[]>();
    for (const task of tasks.values()) {
      const hit = matchTask(
        task,
        query,
        providers
          ? [
              task.provider,
              providers.find((p) => p.id === task.provider)?.name ?? null,
              !isWorktreeSession(task, phoneRoot) && !task.remote ? (phoneBranch ?? null) : null,
            ]
          : undefined,
      );
      if (hit) found.set(task.id, hit);
    }
    return found;
  }, [tasks, query, providers, phoneBranch, phoneRoot]);
  const latestAutomated = useMemo(() => latestAutomatedTaskIds(tasks.values()), [tasks]);
  // Swarm members list under their coordinator, not on their own.
  const swarmMembers = useMemo(() => membersByCoordinator(tasks.values()), [tasks]);
  const groups = useMemo(() => {
    const all = [...tasks.values()].filter(
      (t) =>
        (matches ? matches.has(t.id) : automatedTaskVisible(t, unread, automatedRunFilter, latestAutomated)) &&
        (matches !== null || !swarmMembers.nested.has(t.id)),
    );
    return groupTasks(all, sortBy).filter((g) => g.tasks.length > 0);
  }, [tasks, sortBy, matches, unread, automatedRunFilter, latestAutomated, swarmMembers]);
  return { tasks, unread, matches, swarmMembers, groups };
}
