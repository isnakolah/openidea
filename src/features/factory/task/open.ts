/**
 * Opening a task is picking it: the conversation and the one agents' tab show it, and the window
 * stays where it is. Only Edit There goes to the task's own checkout, by the workbench's switch, so
 * tabs, drafts, unsaved edits and terminals stay with the checkout they belong to.
 */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { AGENTS_WINDOW, editorService, notifications, pickAgent, toolWindowService } from "@/workbench/contributions";
import { switchCheckout } from "@/workbench/switchCheckout";
import { LEAD_ROW, taskRow } from "../place/rows";
import { taskInput } from "../place/views";
import { loadTask, refreshFactory, useFactory } from "../store";
import { tabKey, type TaskTab } from "./places";

interface PlaceState {
  /** The checkout Edit There came from, while this window stands in a task's own one. */
  from: string | null;
  /** A message to bring into view in the conversation; `turn` makes asking twice count. */
  show: { message: string; turn: number } | null;
  /** The page the keyboard goes to once it is on screen. */
  land: string | null;
}

export const usePlace = create<PlaceState>(() => ({ from: null, show: null, land: null }));

const TEXT = "input, textarea, [contenteditable='true']";

/** Puts the keyboard in `el` now that it shows, unless the person writes somewhere. */
export function landOn(el: HTMLElement | null): void {
  usePlace.setState({ land: null });
  if (!document.activeElement?.matches(TEXT)) el?.focus({ preventScroll: true });
}

/** Shows a page of a task in the agents' tab. */
export async function showTab(tab: TaskTab, focus = false): Promise<void> {
  if (tab.task) pickAgent(taskRow(tab.task), { quiet: true });
  if (focus) usePlace.setState({ land: tabKey(tab) });
  await editorService().openInput(taskInput(tab), { focus: false });
}

const refusedOpen = (id: number, error: unknown) =>
  notifications().notify({
    level: "error",
    title: tx`Can't open #${id}`,
    body: error instanceof Error ? error.message : String(error),
  });

let opening = 0;

/** Picks task `id`, on `view` or its page. */
export async function openTask(id: number, view?: string): Promise<void> {
  const turn = ++opening;
  const known = useFactory.getState().factory?.cards.some((c) => c.id === id);
  // A card on the board opens at once; its page reads the rest.
  if (known) return pickAgent(taskRow(id), { view });
  try {
    await loadTask(id);
  } catch (error) {
    if (turn === opening) refusedOpen(id, error);
    return;
  }
  if (turn === opening) pickAgent(taskRow(id), { view });
}

/** The task's own checkout is about to be shown, by Edit There in the one at `from`. */
export async function arrive(task: number, from: string): Promise<void> {
  usePlace.setState({ from });
  if (!useFactory.getState().factory) await refreshFactory();
  // Its files are what the person came for: the middle stays theirs.
  pickAgent(taskRow(task), { quiet: true });
}

/** Goes into the task's own checkout, to work in it by hand. */
export async function editThere(task: number): Promise<void> {
  const { workspace, card } = useFactory.getState().details.get(task) ?? (await loadTask(task));
  if (workspace.state !== "ready" || !workspace.path) return;
  const from = useProject.getState().project?.root ?? "";
  const shown = await switchCheckout(workspace.path, workspace.branch ?? card.title, () => arrive(task, from), {
    action: "factory.task.arrive",
    arg: { task, from },
  });
  if (shown === false)
    notifications().notify({ level: "warning", title: tx`The files of #${task} could not be opened here` });
}

/** Back to the files Edit There came from; else from a task to the whole work. */
export async function goBack(): Promise<void> {
  opening++;
  const { from } = usePlace.getState();
  if (!from) return pickAgent(LEAD_ROW);
  usePlace.setState({ from: null });
  if (!(await switchCheckout(from))) usePlace.setState({ from });
}

/** Whether there is anywhere for `goBack` to go. */
export const canGoBack = () => usePlace.getState().from !== null || useFactory.getState().openTask !== null;

function bring(message: string): void {
  toolWindowService().show(AGENTS_WINDOW, false);
  usePlace.setState((s) => ({ show: { message, turn: (s.show?.turn ?? 0) + 1 } }));
}

/** Brings a message to the Lead or of a task into view, opening its task (`of`, when it is known) if needed. */
export async function showMessage(message: string, of: number | null = null): Promise<void> {
  const { factory, details, openTask: current } = useFactory.getState();
  if (of === null && factory?.leadTalk.some((m) => m.id === message && m.task === null)) {
    if (current !== null) pickAgent(LEAD_ROW, { quiet: true });
    return bring(message);
  }
  const holds = (d: TaskDetail) => d.messages.some((m) => m.id === message);
  const here = current === null ? undefined : details.get(current);
  if (!here || !holds(here)) {
    const task = [...details.values()].find(holds)?.card.id ?? of;
    if (task === null) return;
    if (task !== current) {
      await openTask(task);
      if (!useFactory.getState().details.has(task)) await loadTask(task).catch(() => undefined);
    }
  }
  bring(message);
}
