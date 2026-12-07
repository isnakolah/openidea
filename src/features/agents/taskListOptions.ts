/** Agents task list view options, persisted across sessions. */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";
import { taskGroupStatus } from "./model";

/**
 * Which tasks the list shows: what waits for the user (`forYou`), what runs, what is ready to
 * review, or everything.
 */
export type TaskListFilter = "forYou" | "running" | "review" | "all";

export const TASK_LIST_FILTERS: readonly TaskListFilter[] = ["forYou", "running", "review", "all"];

export interface TaskListOptions {
  /** With several projects in the window, tasks are listed under their project instead of their status. */
  groupByProject: boolean;
  filter: TaskListFilter;
}

const KEY = "openidea.agents.taskList.v1";

const isFilter = (v: unknown): v is TaskListFilter => TASK_LIST_FILTERS.includes(v as TaskListFilter);

function load(): TaskListOptions {
  try {
    const raw = localStorage.getItem(KEY);
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return { groupByProject: o.groupByProject === true, filter: isFilter(o.filter) ? o.filter : "all" };
  } catch {
    return { groupByProject: false, filter: "all" };
  }
}

export const useTaskListOptions = create<TaskListOptions>(() => load());

/** Updates the options and persists them. */
export function setTaskListOptions(patch: Partial<TaskListOptions>) {
  useTaskListOptions.setState(patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(useTaskListOptions.getState()));
  } catch {
    // Storage unavailable: the options last for this session.
  }
}

type FilterTask = Pick<AgentTask, "status" | "interrupted" | "automation">;

/** Whether the task waits for the user: a question or permission, a failure, a usage limit, an interruption. */
export const waitsForUser = (task: FilterTask): boolean => {
  const group = taskGroupStatus(task);
  return group === "needsInput" || group === "failed" || group === "limited" || group === "interrupted";
};

/** Whether `filter` shows the task; the filters follow the list's status groups. */
export function filterShows(filter: TaskListFilter, task: FilterTask): boolean {
  switch (filter) {
    case "all":
      return true;
    case "forYou":
      return waitsForUser(task);
    case "running":
      return taskGroupStatus(task) === "running";
    case "review":
      return taskGroupStatus(task) === "ready";
  }
}

/** How many tasks each filter but All shows. */
export function filterCounts(tasks: Iterable<FilterTask>): Record<Exclude<TaskListFilter, "all">, number> {
  const counts = { forYou: 0, running: 0, review: 0 };
  for (const task of tasks) {
    if (filterShows("forYou", task)) counts.forYou++;
    else if (filterShows("running", task)) counts.running++;
    else if (filterShows("review", task)) counts.review++;
  }
  return counts;
}
