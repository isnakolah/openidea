/**
 * Opening a task is picking it: the conversation and the task's own tab show it, and the window
 * stays where it is. Only Edit There goes to the task's own checkout, by the workbench's switch, so
 * tabs, drafts, unsaved edits and terminals stay with the checkout they belong to.
 */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  AGENTS_WINDOW,
  editorService,
  maybeEditorService,
  notifications,
  pickAgent,
  toolWindowService,
} from "@/workbench/contributions";
import { isOpenHere, switchCheckout } from "@/workbench/switchCheckout";
import { landsByPullRequest } from "../board/model";
import { LEAD_ROW, taskRow } from "../place/rows";
import { worded } from "../shared/hostWords";
import { taskName, withNames } from "../shared/names";
import { isElsewhere } from "../shared/repository";
import { loadTask, refreshFactory, useFactory } from "../store";
import { TASK_KIND, TICKET_KIND, tabKey, tabOf, taskInput, type TaskTab } from "./places";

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

/** Shows a page of a task in the task's tab. */
export async function showTab(tab: TaskTab, focus = false): Promise<void> {
  const key = tabKey(tab);
  if (tab.task) pickAgent(taskRow(tab.task), { quiet: true });
  const editors = editorService();
  await editors.openInput(taskInput(tab), { focus: false });
  // Once the tab shows the page: what had the keyboard on the page before it may be gone by then.
  if (focus) usePlace.setState({ land: key });
  if (!tab.task) return;
  // A session from before had a tab for every page of the task.
  const earlier = editors.openTabs?.().map((t) => t.input) ?? [];
  await Promise.all(
    earlier
      .filter((i) => i.kind === TASK_KIND && i.key !== key && (i.data as TaskTab).task === tab.task)
      .map((i) => editors.closeInput?.(i.key)),
  );
}

const refusedOpen = (id: number, error: unknown) =>
  notifications().notify({
    level: "error",
    title: tx`Can't open ${taskName(id)}`,
    body: withNames(worded(error instanceof Error ? error.message : String(error))),
  });

let opening = 0;

/** Picks the task's row and shows `view` of it, or its page, which takes the keyboard. */
function pickTask(id: number, view?: string) {
  pickAgent(taskRow(id), { view });
  if (!view || view === "overview") usePlace.setState({ land: tabKey({ task: id, view: "place" }) });
}

/** Picks task `id`, on `view` or its page. */
export async function openTask(id: number, view?: string): Promise<void> {
  const turn = ++opening;
  const known = useFactory.getState().factory?.cards.some((c) => c.id === id);
  // A card on the board opens at once; its page reads the rest.
  if (known) return pickTask(id, view);
  try {
    await loadTask(id);
  } catch (error) {
    if (turn === opening) refusedOpen(id, error);
    return;
  }
  if (turn === opening) pickTask(id, view);
}

/**
 * Merges `branch` into the checkout at `repo`; the lines both changed open in the merge viewer.
 * Where work lands by pull request, as it always does outside home, the branch is what the host of the repository has.
 */
function startMerge(task: number, branch: string, repo: string) {
  const { factory, details } = useFactory.getState();
  const card = factory?.cards.find((c) => c.id === task) ?? details.get(task)?.card;
  const byPullRequest = factory && (landsByPullRequest(factory) || (card && isElsewhere(card)));
  const remote = byPullRequest ? "origin" : undefined;
  return executeAction("vcs.mergeBranch", { branch, repo, remote });
}

/** A place in a file of a task's own checkout. */
export interface FilePlace {
  path: string;
  line: number;
  col: number;
}

/** What to do in a task's own checkout once it is there. */
interface There {
  /** Brings this branch in. */
  merge?: string | null;
  /** Goes on in this file. */
  file?: FilePlace | null;
}

/** The task's own checkout is about to be shown, by Edit There in the one at `from`. */
export async function arrive(task: number, from: string, { merge, file }: There = {}): Promise<void> {
  usePlace.setState({ from });
  if (!useFactory.getState().factory) await refreshFactory();
  // Its files are what the person came for: the middle stays theirs.
  pickAgent(taskRow(task), { quiet: true });
  if (file) await editorService().openFile(file.path, { selection: { line: file.line, col: file.col } });
  const here = useProject.getState().project?.root;
  // The frame waits for the arrival before it shows this window, and a merge can ask.
  if (merge && here) void startMerge(task, merge, here);
}

/** Goes into the task's own checkout, to work in it by hand. */
export async function editThere(task: number, { merge, file }: There = {}): Promise<void> {
  const { workspace, card } = useFactory.getState().details.get(task) ?? (await loadTask(task));
  if (workspace.state !== "ready" || !workspace.path) return;
  if (merge && isOpenHere(workspace.path)) return void (await startMerge(task, merge, workspace.path));
  const from = useProject.getState().project?.root ?? "";
  const shown = await switchCheckout(
    workspace.path,
    workspace.branch ?? card.title,
    () => arrive(task, from, { merge, file }),
    {
      action: "factory.task.arrive",
      arg: { task, from, ...(merge && { merge }), ...(file && { file }) },
    },
  );
  if (shown === false)
    notifications().notify({ level: "warning", title: tx`The files of ${taskName(task)} could not be opened here.` });
}

/** From a task to the whole work, with the keyboard. */
export function leaveTask(): void {
  pickAgent(LEAD_ROW);
  // The page that had the keyboard is gone: it is with the one that comes, not nowhere.
  requestAnimationFrame(() => {
    const at = document.activeElement;
    if (!at || at === document.body || at.checkVisibility?.() === false) maybeEditorService()?.focus?.();
  });
}

/** The task whose tab is in front on anything but its overview. */
function insideOf(): number | null {
  const at = maybeEditorService()?.activeInput?.();
  if (at?.kind !== TASK_KIND) return null;
  const { task, view } = tabOf(at);
  return task && view !== "place" ? task : null;
}

/**
 * One step out: from a view of a task to its overview, from there to the files Edit There came from,
 * else to the whole work. `toFiles` goes to those files from wherever one is.
 */
export async function goBack(toFiles = false): Promise<void> {
  opening++;
  const { from } = usePlace.getState();
  const inside = from && toFiles ? null : insideOf();
  if (inside !== null) return showTab({ task: inside, view: "place" }, true);
  if (!from) return leaveTask();
  usePlace.setState({ from: null });
  if (!(await switchCheckout(from))) usePlace.setState({ from });
}

/** Whether there is anywhere for `goBack` to go. */
export const canGoBack = () =>
  usePlace.getState().from !== null ||
  useFactory.getState().openTask !== null ||
  // A ticket without a card is no open task, and its page is left the same way.
  maybeEditorService()?.activeInput?.()?.kind === TICKET_KIND;

/** Asks whoever shows `message` to bring it into view: the Lead's conversation, or its task's activity. */
function bring(message: string): void {
  usePlace.setState((s) => ({ show: { message, turn: (s.show?.turn ?? 0) + 1 } }));
}

/** Brings a message to the Lead or of a task into view, opening its task (`of`, when it is known) if needed. */
export async function showMessage(message: string, of: number | null = null): Promise<void> {
  const { factory, details, openTask: current } = useFactory.getState();
  if (of === null && factory?.leadTalk.some((m) => m.id === message && m.task === null)) {
    if (current !== null) pickAgent(LEAD_ROW, { quiet: true });
    toolWindowService().show(AGENTS_WINDOW, false);
    return bring(message);
  }
  const holds = (d: TaskDetail) => d.messages.some((m) => m.id === message);
  const here = current === null ? undefined : details.get(current);
  let task = current;
  if (!here || !holds(here)) {
    task = [...details.values()].find(holds)?.card.id ?? of;
    if (task === null) return;
    if (task !== current) {
      await openTask(task);
      if (!useFactory.getState().details.has(task)) await loadTask(task).catch(() => undefined);
    }
  }
  // What is said on a task stands in its activity, on the task's own page.
  if (task !== null) await showTab({ task, view: "place" });
  bring(message);
}
