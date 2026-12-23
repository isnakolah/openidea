/** The Design tab's own state and its copy of the design book. */
import { create } from "zustand";
import type { DesignBook, DesignFrame, DesignKind, FactoryAction, FactoryReceipt } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { act, setDraft, useFactory } from "../store";
import type { Anchor } from "./anchor";
import { isToChoose, WHOLE_BOOK } from "./model";
import type { Point, View } from "./viewport";

export type DesignView = "book" | "canvas" | "history";
export type CompareMode = "side" | "one" | "try";
export type CommentFilter = "open" | "resolved" | "all";

export interface DesignUi {
  /** `undefined` until it was read. */
  book: DesignBook | undefined;
  /** Why it could not be read. */
  error: string | null;
  view: DesignView;
  kind: DesignKind;
  entry: string | null;
  /** The page on the canvas; `null` picks the first one. */
  page: string | null;
  /** A decided page shows its options again. */
  options: boolean;
  tool: "select" | "comment";
  selection: readonly string[];
  comment: string | null;
  /** Where a comment is being written. */
  writing: (Anchor & { page: string }) | null;
  /** Frames the person moved that the factory has not confirmed yet. */
  moves: Readonly<Record<string, Point>>;
  /** Where each page is looked at from. */
  views: Readonly<Record<string, View>>;
  /** The entry shown before and after a change. */
  compare: { entry: string; version: number } | null;
  compareMode: CompareMode;
  filter: CommentFilter;
  /** Only comments this person wrote in. */
  author: string | null;
  /** The Design comments window is on screen. */
  commentsShown: boolean;
}

const FRESH: DesignUi = {
  book: undefined,
  error: null,
  view: "book",
  kind: "screen",
  entry: null,
  page: null,
  options: false,
  tool: "select",
  selection: [],
  comment: null,
  writing: null,
  moves: {},
  views: {},
  compare: null,
  compareMode: "side",
  filter: "open",
  author: null,
  commentsShown: false,
};

export const useDesign = create<DesignUi>(() => FRESH);
const set = useDesign.setState;
const get = useDesign.getState;

// ---------------------------------------------------------------------------
// The side list

const NARROW_KEY = "openidea.factory.designList";

function storedNarrow(): boolean {
  try {
    return localStorage.getItem(NARROW_KEY) === "icons";
  } catch {
    return false;
  }
}

/** The side list is a strip of icons; remembered for every project. */
export const useSideList = create<{ narrow: boolean }>(() => ({ narrow: storedNarrow() }));

export function setNarrow(narrow: boolean) {
  useSideList.setState({ narrow });
  try {
    localStorage.setItem(NARROW_KEY, narrow ? "icons" : "names");
  } catch {
    // Kept for this window only.
  }
}

// ---------------------------------------------------------------------------
// The book

let reading: Promise<void> | null = null;
let after: Promise<void> | null = null;
let wanted = false;

async function read(): Promise<void> {
  const root = useProject.getState().project?.root;
  try {
    const book = await factoryClient().design();
    if (useProject.getState().project?.root === root) set({ book, error: null });
  } catch (e) {
    set({ error: worded(e instanceof Error ? e.message : String(e)) });
  }
}

/** Reads the book again. A call during a read gets the read that follows it. */
export function loadBook(): Promise<void> {
  if (reading) return (after ??= reading.then(() => ((after = null), loadBook())));
  reading = read().finally(() => (reading = null));
  return reading;
}

/** A view shows the book: it is read now and after every change of the factory. */
export function wantBook() {
  if (wanted) return;
  wanted = true;
  void loadBook();
}

export function startDesign(): () => void {
  const offFactory = useFactory.subscribe((s, before) => {
    if (wanted && s.factory && s.factory.revision !== before.factory?.revision) void loadBook();
  });
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    set({ ...FRESH, commentsShown: get().commentsShown });
    if (wanted) void loadBook();
  });
  return () => {
    offFactory();
    offProject();
    wanted = false;
  };
}

/** One change of the design; the book is current again when it resolves. */
export async function change(action: FactoryAction): Promise<FactoryReceipt | null> {
  const receipt = await act(action);
  if (receipt) await loadBook();
  return receipt;
}

// ---------------------------------------------------------------------------
// Moving around

export const pageOf = (s: Pick<DesignUi, "book" | "page">): string =>
  s.page !== null && (s.page === WHOLE_BOOK || s.book?.pages.some((p) => p.id === s.page))
    ? s.page
    : (s.book?.pages[0]?.id ?? WHOLE_BOOK);

/** Whether the canvas shows the options of `page` instead of its frames. */
export function showsOptions(s: Pick<DesignUi, "book" | "page" | "options">): boolean {
  const page = s.book?.pages.find((p) => p.id === pageOf(s));
  return !!page?.choice && (isToChoose(page) || s.options);
}

export const openPage = (page: string, options = false) =>
  set({ view: "canvas", page, options, selection: [], comment: null, writing: null, compare: null });

export const openEntry = (entry: string | null, kind?: DesignKind) =>
  set({ view: "book", entry, compare: null, ...(kind ? { kind } : {}) });

/** Shows an entry's frame on its page, else the entry among the whole book. */
export function openOnCanvas(entryId: string) {
  const { book } = get();
  const entry = book?.entries.find((e) => e.id === entryId);
  const frame = book?.frames.find((f) => f.id === entry?.frame && book.pages.some((p) => p.id === f.page));
  openPage(frame?.page ?? WHOLE_BOOK);
  set({ selection: [frame?.id ?? entryId] });
}

export function openComment(id: string | null) {
  const comment = get().book?.comments.find((c) => c.id === id);
  if (!comment) return set({ comment: null });
  if (get().view !== "canvas" || pageOf(get()) !== comment.page) openPage(comment.page);
  set({ comment: comment.id, writing: null, tool: "select", selection: comment.frame === null ? [] : [comment.frame] });
}

export const setView = (page: string, view: View) => set((s) => ({ views: { ...s.views, [page]: view } }));

// ---------------------------------------------------------------------------
// Moving frames

let sending: Promise<void> = Promise.resolve();

/**
 * Moves frames at once on screen, then asks the factory. A refused move goes back to where the
 * record has the frame; a frame moved again before its turn is only sent with its last place.
 */
export function moveFrames(to: Readonly<Record<string, Point>>): Promise<void> {
  const moved = Object.entries(to);
  set((s) => ({ moves: { ...s.moves, ...to } }));
  sending = sending.then(async () => {
    for (const [frame, place] of moved) {
      if (get().moves[frame] !== place) continue;
      const asked = get().book;
      // oxlint-disable-next-line no-await-in-loop -- the factory takes one change at a time, in this order
      await change({ type: "designFrameMove", frame, x: place.x, y: place.y });
      // The project changed meanwhile: its book has other frames.
      if (!asked || get().moves[frame] !== place) continue;
      set(({ moves: { [frame]: _done, ...moves } }) => ({ moves }));
    }
  });
  return sending;
}

export const placed = (frame: DesignFrame, moves: DesignUi["moves"]): DesignFrame => {
  const to = moves[frame.id];
  return to ? { ...frame, x: to.x, y: to.y } : frame;
};

// ---------------------------------------------------------------------------
// Comments

export const newCommentDraft = (page: string) => `design:new:${page}`;
export const replyDraft = (comment: string) => `design:${comment}`;

/** Opens the box for a new comment at a place; what was written there before is still in it. */
export function writeAt(page: string, anchor: Anchor, text?: string) {
  if (text !== undefined && !useFactory.getState().drafts[newCommentDraft(page)]) setDraft(newCommentDraft(page), text);
  set({ writing: { ...anchor, page }, comment: null });
}

export async function sendComment(text: string): Promise<boolean> {
  const { writing } = get();
  if (!writing) return false;
  const { page, frame, x, y } = writing;
  const receipt = await change({ type: "designComment", page, frame, x, y, text });
  if (!receipt) return false;
  if (get().writing === writing) set({ writing: null, tool: "select", comment: receipt.made });
  return true;
}

export const sendReply = async (comment: string, text: string) =>
  (await change({ type: "designReply", comment, text })) !== null;

export async function resolveComment(comment: string): Promise<boolean> {
  if (!(await change({ type: "designResolve", comment }))) return false;
  if (get().comment === comment) set({ comment: null });
  return true;
}
