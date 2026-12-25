/** The phone's agent task list options, persisted across sessions. */
import { create } from "zustand";

export type TaskSortBy = "created" | "updated";

interface TaskListOptions {
  /** Order of active tasks within each group: creation time (default, stable across turns) or last update. */
  sortBy: TaskSortBy;
}

const KEY = "openidea.agents.taskList.v1";

export function loadTaskListOptions(): TaskListOptions {
  try {
    const raw = localStorage.getItem(KEY);
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return { sortBy: o.sortBy === "updated" ? "updated" : "created" };
  } catch {
    return { sortBy: "created" };
  }
}

export const useTaskListOptions = create<TaskListOptions>(() => loadTaskListOptions());

/** Updates the options and persists them. */
export function setTaskListOptions(patch: Partial<TaskListOptions>) {
  useTaskListOptions.setState(patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(useTaskListOptions.getState()));
  } catch {
    // Storage unavailable: the options last for this session.
  }
}
