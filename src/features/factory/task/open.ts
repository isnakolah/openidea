/**
 * Opening a task and coming back. A task is a place: the window goes to where the work is, and
 * Back returns to exactly what was left. Moving between checkouts is the workbench's own switch,
 * so tabs, drafts, unsaved edits and terminals stay with the checkout they belong to.
 */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  editorService,
  maybeEditorService,
  notifications,
  toolWindowService,
  type EditorInput,
} from "@/workbench/contributions";
import { isOpenHere, switchCheckout } from "@/workbench/switchCheckout";
import { loadTask, useFactory } from "../store";
import { follow, memberNamed, stopFollowing, watch } from "./follow";
import { openingOf, pageOf, tabKey, type TaskTab } from "./places";

export const TASK_KIND = "factory.task";
export const TASK_WINDOW = "factory-task";
const LEAD_WINDOW = "factory-lead";

/** What the window showed before the first task was opened. */
interface Left {
  root: string;
  input: EditorInput | null;
  focus: HTMLElement | null;
  /** The panel the task's conversation took the place of. */
  panel: string | null;
}

interface PlaceState {
  left: Left | null;
  /** Tabs opened on the way, closed again by Back. */
  opened: readonly string[];
  /** A message to bring into view in the conversation; `turn` makes asking twice count. */
  show: { message: string; turn: number } | null;
  /** Where the keyboard goes once it is on screen: a tab's key, or the message box. */
  land: string | null;
}

/** `land`: a file is in front, so the keyboard goes to the message box. */
export const BOX = "box";

export const usePlace = create<PlaceState>(() => ({ left: null, opened: [], show: null, land: null }));

const rootNow = () => useProject.getState().project?.root ?? "";

function remember(root = rootNow()): void {
  if (usePlace.getState().left) return;
  const windows = toolWindowService();
  const here = root === rootNow();
  usePlace.setState({
    left: {
      root,
      input: here ? (maybeEditorService()?.activeInput?.() ?? null) : null,
      focus: here && document.activeElement instanceof HTMLElement ? document.activeElement : null,
      panel: here && windows.isVisible(LEAD_WINDOW) ? LEAD_WINDOW : null,
    },
  });
}

const TEXT = "input, textarea, [contenteditable='true']";

/** Puts the keyboard in `el` now that it shows, unless the person writes somewhere. */
export function landOn(el: HTMLElement | null): void {
  usePlace.setState({ land: null });
  if (!document.activeElement?.matches(TEXT)) el?.focus({ preventScroll: true });
}

/** Shows a tab of a task. Tabs that were already open are not Back's to close. */
export async function showTab(tab: TaskTab, focus = false): Promise<void> {
  const key = tabKey(tab);
  const editors = editorService();
  const known = editors.openTabs?.().some((t) => t.input.key === key);
  if (focus) usePlace.setState({ land: key });
  await editors.openInput({ kind: TASK_KIND, key, data: tab }, { focus: false });
  if (!known) usePlace.setState((s) => ({ opened: s.opened.includes(key) ? s.opened : [...s.opened, key] }));
}

function enter(detail: TaskDetail) {
  const { id } = detail.card;
  useFactory.setState((s) => ({ openTask: id, selected: id, following: s.openTask === id ? s.following : null }));
  toolWindowService().show(TASK_WINDOW, false);
}

/** This window stands where the task is: shows its page, or whoever is building it. */
async function settle(detail: TaskDetail): Promise<void> {
  enter(detail);
  const opening = openingOf(detail, useFactory.getState().factory?.host);
  if (opening.type === "checkout" && opening.follow && isOpenHere(opening.path)) {
    const page = pageOf(detail, useFactory.getState().factory?.host);
    // A candidate, or what came back with one, stays in front, with the line of whoever has it
    // under it. The line comes last: opening a tab counts as looking around.
    if (page !== "brief") {
      await showTab({ task: detail.card.id, view: "place" }, true);
      await watch(opening.follow, true);
      return;
    }
    // While it is built the work itself is the page. An editor without tabs has nothing to
    // follow in yet: the brief says what is being built.
    if ((await watch(opening.follow)) && editorService().openTabs?.().length) {
      usePlace.setState({ land: BOX });
      return;
    }
  }
  await showTab({ task: detail.card.id, view: "place" }, true);
}

let opening = 0;

export async function openTask(id: number): Promise<void> {
  const turn = ++opening;
  let detail: TaskDetail;
  try {
    detail = await loadTask(id);
  } catch (error) {
    if (turn !== opening) return;
    notifications().notify({
      level: "error",
      title: tx`Can't open #${id}`,
      body: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  // Another card was clicked meanwhile.
  if (turn !== opening) return;
  const to = openingOf(detail, useFactory.getState().factory?.host);
  if (to.type === "page" || isOpenHere(to.path)) {
    remember();
    return settle(detail);
  }
  const root = rootNow();
  const back = usePlace.getState().left;
  remember();
  const left = usePlace.getState().left;
  const shown = await switchCheckout(
    to.path,
    to.target,
    async () => {
      // The store starts over with the project; the place to go back to does not.
      usePlace.setState({ left });
      await settle(await loadTask(id));
    },
    { action: "factory.task.arrive", arg: { task: id, from: left?.root ?? root } },
  );
  if (shown === "here") return;
  // This window stays as it was, behind the other one or because the switch did not happen.
  usePlace.setState({ left: back });
  if (shown === false && turn === opening) {
    remember();
    enter(detail);
    await showTab({ task: id, view: "place" }, true);
  }
}

/** The worktree's own window is about to be shown for `task`, asked from the one at `from`. */
export async function arrive(task: number, from: string, person: string | null = null): Promise<void> {
  usePlace.setState({ left: null });
  remember(from);
  const detail = await loadTask(task);
  if (!person) return settle(detail);
  enter(detail);
  await follow(person);
}

/**
 * Follows one person of the open task, going to the worktree they are in if this window is not
 * there. Someone at work on another task is followed there.
 */
export async function followPerson(name: string): Promise<void> {
  const member = memberNamed(name);
  const { openTask: current } = useFactory.getState();
  const task = member?.task ?? current;
  if (task === null) return;
  if (!member?.worktree || isOpenHere(member.worktree)) {
    if (task !== current) enter(await loadTask(task));
    await follow(name);
    return;
  }
  const from = usePlace.getState().left?.root ?? rootNow();
  remember();
  const { left } = usePlace.getState();
  await switchCheckout(
    member.worktree,
    member.branch ?? undefined,
    async () => {
      usePlace.setState({ left });
      enter(await loadTask(task));
      await follow(name);
    },
    { action: "factory.task.arrive", arg: { task, from, person: name } },
  );
}

/** Returns to what was on screen before the task. */
export async function goBack(): Promise<void> {
  opening++;
  const { left, opened } = usePlace.getState();
  stopFollowing();
  usePlace.setState({ left: null, opened: [], land: null });
  if (left && left.root !== rootNow()) {
    const shown = await switchCheckout(left.root, undefined, () => restore(left, []));
    if (shown) return;
    usePlace.setState({ left, opened });
    return;
  }
  await restore(left, opened);
}

async function restore(left: Left | null, opened: readonly string[]): Promise<void> {
  useFactory.setState({ openTask: null, following: null });
  const editors = editorService();
  const { input } = left ?? {};
  if (input) await editors.openInput(input, { focus: false });
  else await executeAction("factory.board.open");
  for (const key of opened) if (key !== input?.key) void editors.closeInput?.(key);
  const windows = toolWindowService();
  if (left?.panel) windows.show(left.panel, false);
  else windows.hide(TASK_WINDOW);
  if (left?.focus?.isConnected && left.focus !== document.body) left.focus.focus({ preventScroll: true });
  else editors.focus?.();
}

/** Brings a message of the open task into view, opening its task (`of`, when it is known) if needed. */
export async function showMessage(message: string, of: number | null = null): Promise<void> {
  const { factory } = useFactory.getState();
  if (of === null && factory?.leadTalk.some((m) => m.id === message && m.task === null)) {
    await executeAction("factory.lead.open");
    useFactory.setState((s) => ({ leadShow: { message, turn: (s.leadShow?.turn ?? 0) + 1 } }));
    return;
  }
  const holds = (d: TaskDetail) => d.messages.some((m) => m.id === message);
  const { details, openTask: current } = useFactory.getState();
  const here = current === null ? undefined : details.get(current);
  if (!here || !holds(here)) {
    const task = [...details.values()].find(holds)?.card.id ?? of;
    if (task === null) return;
    if (task !== current) await openTask(task);
  }
  toolWindowService().show(TASK_WINDOW, false);
  usePlace.setState((s) => ({ show: { message, turn: (s.show?.turn ?? 0) + 1 } }));
}
