/**
 * The Agent panel's work item state: which view the task list shows (Work or Status, per
 * project), the open work item page, the Switch Work Item popup, and the item this window
 * was in before the last switch. Work items themselves are derived (`workItems.ts`).
 */
import { useMemo } from "react";
import { create } from "zustand";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { entriesKey } from "./model";
import { extractSessionAssets } from "./sessionAssetsModel";
import { useAgents } from "./store";
import { deriveWorkItems, linksFromAssets, type TaskLinks, type WorkItem } from "./workItems";

export type AgentsListView = "work" | "status";

/** The item this window left with its last switch, so Back and Switch Work Item can return to it. */
export interface PreviousItem {
  id: string;
  key: string;
  task: string;
}

interface WorkItemUiState {
  /** View of the task list, by project root. */
  views: Record<string, AgentsListView>;
  /** The work item page shown instead of the list. */
  page: string | null;
  switcher: { open: boolean; anchor: HTMLElement | null };
  previous: PreviousItem | null;
}

const VIEWS_KEY = "openidea.agents.listView.v1";
const LINKS_KEY = "openidea.agents.workItemLinks.v1";
const MAX_LINKS = 500;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the state lasts for this session.
  }
}

export const useWorkItemUi = create<WorkItemUiState>(() => ({
  views: loadJson<Record<string, AgentsListView>>(VIEWS_KEY, {}),
  page: null,
  switcher: { open: false, anchor: null },
  previous: null,
}));

const viewKey = () => useProject.getState().project?.root ?? "";

/** The task list's view in this project; Work unless the user picked Status. */
export function useAgentsListView(): AgentsListView {
  const root = useProject((s) => s.project?.root ?? "");
  return useWorkItemUi((s) => s.views[root] ?? "work");
}

export function setAgentsListView(view: AgentsListView) {
  const views = { ...useWorkItemUi.getState().views, [viewKey()]: view };
  useWorkItemUi.setState({ views, page: null });
  saveJson(VIEWS_KEY, views);
}

export const openWorkItemPage = (id: string | null) => useWorkItemUi.setState({ page: id });

/** Opens Switch Work Item under `anchor`, or centred in the window. */
export const openSwitcher = (anchor: HTMLElement | null = null) =>
  useWorkItemUi.setState({ switcher: { open: true, anchor } });

export const closeSwitcher = () => useWorkItemUi.setState({ switcher: { open: false, anchor: null } });

export const setPreviousItem = (previous: PreviousItem | null) => useWorkItemUi.setState({ previous });

/**
 * Links read from each session's assets while its conversation was loaded, kept so the session
 * stays in its item after the conversation is released and across restarts.
 */
let rememberedLinks: Record<string, TaskLinks> | null = null;

function remembered(): Record<string, TaskLinks> {
  rememberedLinks ??= loadJson<Record<string, TaskLinks>>(LINKS_KEY, {});
  return rememberedLinks;
}

function rememberLinks(task: string, links: TaskLinks) {
  const all = remembered();
  const before = all[task];
  if (!links.primary && !links.pr) return;
  if (before && JSON.stringify(before) === JSON.stringify(links)) return;
  delete all[task];
  all[task] = links;
  const ids = Object.keys(all);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_LINKS))) delete all[id];
  saveJson(LINKS_KEY, all);
}

/** The links of `task` from its loaded conversation, else the ones remembered. */
function taskLinks(task: AgentTask, entries: ReadonlyMap<string, AgentEntry[]>): TaskLinks | null {
  const loaded = entries.get(entriesKey(task.id, null));
  if (loaded?.length) {
    const links = linksFromAssets(extractSessionAssets({ task, entries: loaded }));
    rememberLinks(task.id, links);
    if (links.primary || links.pr) return links;
  }
  return remembered()[task.id] ?? null;
}

type Include = (task: AgentTask) => boolean;
type Source = Pick<ReturnType<typeof useAgents.getState>, "tasks" | "organize" | "entries">;

function computeWorkItems({ tasks, organize, entries }: Source, include?: Include): WorkItem[] {
  const kept = [...tasks.values()].filter((t) => (include ? include(t) : t.status !== "archived"));
  const links = new Map(kept.map((t) => [t.id, taskLinks(t, entries)]));
  return deriveWorkItems(kept, { organize, linksOf: (id) => links.get(id) });
}

/** The project's work items, from the tasks `include` keeps (all but archived ones by default). */
export function useWorkItems(include?: Include): WorkItem[] {
  const tasks = useAgents((s) => s.tasks);
  const organize = useAgents((s) => s.organize);
  const entries = useAgents((s) => s.entries);
  return useMemo(() => computeWorkItems({ tasks, organize, entries }, include), [tasks, organize, entries, include]);
}

/** The work items right now, outside React. */
export const workItemsNow = (include?: Include): WorkItem[] => computeWorkItems(useAgents.getState(), include);
