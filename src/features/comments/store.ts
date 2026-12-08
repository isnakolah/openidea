/**
 * The project's comment threads, the comment boxes being written, Comment mode per rendered
 * view and which thread's card is open. Threads persist per project (`persist.ts`); boxes,
 * the open card and the modes last as long as the window.
 */
import { create } from "zustand";
import {
  type CommentTarget,
  type CommentThread,
  type ThreadAction,
  reduceThreads,
  serializeThreads,
  parseThreads,
} from "./model";
import { loadComments, saveComments } from "./persist";

/** A comment box not sent yet: where it is and what is typed. */
export interface Composer {
  id: string;
  path: string;
  target: CommentTarget;
  section: string[];
  text: string;
  /** The view it shows in: a rendered view's tab, `editor` for code editors and diffs. */
  view: string;
  /** Bumped to move the focus into it. */
  focus: number;
  /** Where the focus was when it opened, given back on Escape. */
  returnFocus?: HTMLElement | null;
}

interface CommentsState {
  /** The project whose threads these are; null before one loads. */
  root: string | null;
  loaded: boolean;
  threads: CommentThread[];
  composers: Composer[];
  /** The thread whose card is open. */
  active: string | null;
  /** Rendered views (tab ids) in Comment mode. */
  modeTabs: readonly string[];
  /** The rendered view that had the focus last, which the keys act on. */
  focusedView: string | null;
}

export const useComments = create<CommentsState>(() => ({
  root: null,
  loaded: false,
  threads: [],
  composers: [],
  active: null,
  modeTabs: [],
  focusedView: null,
}));

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let loadSeq = 0;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushComments(), 300);
}

/** Writes the threads now (also before the window leaves the project). */
export async function flushComments(): Promise<void> {
  clearTimeout(saveTimer);
  const { root, loaded, threads } = useComments.getState();
  if (!root || !loaded) return;
  await saveComments(root, serializeThreads(threads)).catch((e: unknown) =>
    console.warn("comments: could not save", e),
  );
}

export function dispatch(action: ThreadAction) {
  const s = useComments.getState();
  const threads = reduceThreads(s.threads, action);
  if (threads === s.threads) return;
  if (action.type === "remove") snapshots.delete(action.id);
  const active = s.active && threads.some((t) => t.id === s.active) ? s.active : null;
  useComments.setState({ threads, active });
  if (action.type !== "load") scheduleSave();
}

/** Loads the threads of the project at `root` (null: none open). */
export async function loadProjectComments(root: string | null): Promise<void> {
  const s = useComments.getState();
  if (s.root === root) return;
  if (s.root && s.loaded) await flushComments();
  const seq = ++loadSeq;
  useComments.setState({ root, loaded: false, threads: [], composers: [], active: null, modeTabs: [] });
  if (!root) return;
  let text: string | null = null;
  try {
    text = await loadComments(root);
  } catch (e) {
    console.warn("comments: could not load", e);
  }
  if (seq !== loadSeq) return;
  useComments.setState({ loaded: true, threads: parseThreads(text) });
}

export function threadById(id: string): CommentThread | undefined {
  return useComments.getState().threads.find((t) => t.id === id);
}

export function setActive(id: string | null) {
  if (useComments.getState().active !== id) useComments.setState({ active: id });
}

// ---------------------------------------------------------------------------
// Comment boxes

let composerSeq = 0;

/** Opens a box (one per view: a new one replaces the empty box there). */
export function openComposer(c: Omit<Composer, "id" | "focus">, focus = true): Composer {
  const composer: Composer = { ...c, id: `composer-${++composerSeq}`, focus: focus ? 1 : 0 };
  useComments.setState((s) => ({
    composers: [...s.composers.filter((x) => x.view !== c.view), composer],
    active: null,
  }));
  return composer;
}

export function updateComposer(id: string, patch: Partial<Omit<Composer, "id">>) {
  useComments.setState((s) => ({ composers: s.composers.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
}

export function closeComposer(id: string) {
  useComments.setState((s) => ({ composers: s.composers.filter((c) => c.id !== id) }));
}

// ---------------------------------------------------------------------------
// Comment mode

export function isCommentMode(tabId: string): boolean {
  return useComments.getState().modeTabs.includes(tabId);
}

export function setCommentMode(tabId: string, on: boolean) {
  useComments.setState((s) => {
    const has = s.modeTabs.includes(tabId);
    if (has === on) return s;
    return { modeTabs: on ? [...s.modeTabs, tabId] : s.modeTabs.filter((t) => t !== tabId) };
  });
}

// ---------------------------------------------------------------------------
// What Claude changed: the file's text when the comment was sent and when Claude replied,
// kept for Show diff and Undo while the window is open.

const snapshots = new Map<string, { base: string; after?: string }>();

export function setBaseText(threadId: string, base: string) {
  snapshots.set(threadId, { base });
}

export function setAfterText(threadId: string, after: string) {
  const s = snapshots.get(threadId);
  if (s) snapshots.set(threadId, { ...s, after });
}

export function snapshotOf(threadId: string): { base: string; after?: string } | undefined {
  return snapshots.get(threadId);
}
