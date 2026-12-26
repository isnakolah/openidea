/** The views of a task's page beside its overview: each belongs to its own area, the page draws their tabs. */
import type { ReactNode } from "react";
import { create } from "zustand";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { showTab } from "./open";

export type TaskSubView = "changes" | "checks" | "flows" | "delivery" | "usage";

export interface TaskSubViewEntry {
  id: TaskSubView;
  /** The small count after the tab's name ("3", "3/3", "412k"), or null. */
  count?: (detail: TaskDetail, factory: FactorySnapshot) => string | null;
  /** Red when something in it failed. */
  failed?: (detail: TaskDetail) => boolean;
  render: (props: { detail: TaskDetail }) => ReactNode;
}

/** What a view is asked to show first. */
export interface TaskSubViewAt {
  path?: string;
  line?: number;
  check?: string;
  step?: number;
  /** For the changes: the candidate, the one it is compared with (`null`: where it started), and a `Grant`'s id. */
  letter?: string;
  against?: string | null;
  grant?: string;
}

const ORDER: readonly TaskSubView[] = ["changes", "checks", "flows", "delivery", "usage"];

const TITLES: Record<TaskSubView, string> = {
  changes: "Changes",
  checks: "Checks",
  flows: "Flows",
  delivery: "Delivery",
  usage: "Usage",
};

/** The name of a view, translated. */
export const subViewTitle = (view: TaskSubView) => (view === "usage" ? t("factory.usage") : tx(TITLES[view]));

interface TaskSubViews {
  entries: readonly TaskSubViewEntry[];
  at: Readonly<Record<number, TaskSubViewAt | null>>;
}

const useSubViews = create<TaskSubViews>(() => ({ entries: [], at: {} }));

export function registerTaskSubView(entry: TaskSubViewEntry): () => void {
  useSubViews.setState((s) => ({
    entries: [...s.entries.filter((e) => e.id !== entry.id), entry].sort(
      (a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id),
    ),
  }));
  return () => useSubViews.setState((s) => ({ entries: s.entries.filter((e) => e !== entry) }));
}

export const taskSubViews = () => useSubViews.getState().entries;
export const useTaskSubViews = () => useSubViews((s) => s.entries);

/** Opens task `task` on `view`, its overview when `null`; `at` is what the view shows first. */
export async function openTaskSubView(task: number, view: TaskSubView | null, at?: TaskSubViewAt): Promise<void> {
  useSubViews.setState((s) => ({ at: { ...s.at, [task]: at ?? null } }));
  await showTab({ task, view: view ?? "place" }, true);
}

/** What the last `openTaskSubView` asked to show. */
export const useTaskSubViewAt = (task: number): TaskSubViewAt | null => useSubViews((s) => s.at[task] ?? null);
