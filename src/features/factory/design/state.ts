/** The Design tab's own state and its copy of the design book. */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { tx } from "@/platform/i18n";
import {
  isErrorKind,
  onIdeEvent,
  type DesignBook,
  type DesignCaptured,
  type DesignDrawRequest,
  type DesignFrame,
  type DesignFrameChange,
  type DesignFrameState,
  type DesignKind,
  type DesignPage,
  type DesignPageChange,
  type DesignShelf,
  type FactoryAction,
  type FactoryReceipt,
} from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { notifications, useDesignCapture } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { act, onlyHere, refreshFactory, refused, setDraft, useFactory } from "../store";
import type { Anchor } from "./anchor";
import { featureOf, featuresOn, storyOf, type Feature, type Wanted } from "./features";
import { framesOn, groupsOn, isEditable, isToChoose, pagesOn, spotOf, stateOf, WHOLE_BOOK } from "./model";
import type { Show } from "./standing";
import type { Point, View } from "./viewport";

export type DesignView = "book" | "canvas" | "history";
export type CompareMode = "side" | "one" | "try";
export type CommentFilter = "open" | "resolved" | "all";

/**
 * What lies over the canvas: an entry or a state beside an earlier drawing of it, or a state beside
 * the built one it was copied from. `digest` picks the earlier one, `atMs` the one of that time.
 */
export type Compare =
  | { of: "entry" | "state"; id: string; digest: string | null; atMs?: number | null }
  | { of: "built"; id: string };

export interface DesignUi {
  /** `undefined` until it was read. */
  book: DesignBook | undefined;
  /** Of the book that was read; the host sends no book while it is still the same. Empty: the project has none. */
  stamp: string | null;
  /** Why it could not be read. */
  error: string | null;
  view: DesignView;
  kind: DesignKind;
  entry: string | null;
  /** The shelf the list shows; `null` until the person picked one in this project. */
  shelf: DesignShelf | null;
  /** The page on the canvas; `null` shows the feature or all of Coming Next, and of Built the first page. */
  page: string | null;
  /** The feature on the canvas while no page of Coming Next is. */
  feature: string | null;
  /** The design or feature that was left for what is over it: it is in view and has the keyboard. */
  cameFrom: string | null;
  /** The only kind of designs the list and the canvas show. */
  only: Show | null;
  /** The story of the feature shown is being typed. */
  telling: boolean;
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
  /** Which state each frame shows, by frame; the first one when it is not here. */
  states: Readonly<Record<string, string>>;
  /** Frames whose states are all drawn under them. */
  spread: readonly string[];
  /** The page or group with the cursor in the list. */
  listed: string | null;
  /** What is typed to find pages; `null` while the field is not there. */
  finding: string | null;
  /** The page or group whose name is being typed in the list. */
  renaming: string | null;
  /** What is being approved, and the button that asked. */
  making: (Wanted & { anchor: HTMLElement | null; toList: boolean }) | null;
  /** What is selected in the list when that is more than one row. */
  picked: Wanted | null;
  /** Something is being approved or taken back: no other approval starts meanwhile. */
  approving: boolean;
  /** Counts up when the list has to take the keyboard. */
  toList: number;
  compare: Compare | null;
  compareMode: CompareMode;
  filter: CommentFilter;
  /** Only comments this person wrote in. */
  author: string | null;
  /** The Design comments window is on screen. */
  commentsShown: boolean;
  /** A capture was asked for; how far it is comes with `useDesignCapture`. */
  asking: boolean;
  /** Why the last capture did not begin. */
  uncaptured: string | null;
  /** The result that is not shown any more: it was closed, or another capture was asked for. */
  putAway: DesignCaptured | null;
  /** What was accepted as a sample since the last capture, see `leftKey`. */
  accepted: readonly string[];
  /** The box that says how Built is filled is open. */
  filling: boolean;
}

const FRESH: DesignUi = {
  book: undefined,
  stamp: null,
  error: null,
  view: "book",
  kind: "screen",
  entry: null,
  shelf: null,
  page: null,
  feature: null,
  cameFrom: null,
  only: null,
  telling: false,
  options: false,
  tool: "select",
  selection: [],
  comment: null,
  writing: null,
  moves: {},
  views: {},
  states: {},
  spread: [],
  listed: null,
  finding: null,
  renaming: null,
  making: null,
  picked: null,
  approving: false,
  toList: 0,
  compare: null,
  compareMode: "side",
  filter: "open",
  author: null,
  commentsShown: false,
  asking: false,
  uncaptured: null,
  putAway: null,
  accepted: [],
  filling: false,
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
// The shelf

const SHELF_KEY = "openidea.factory.designShelf";

function storedShelves(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SHELF_KEY) ?? "{}");
    return typeof kept === "object" && kept !== null ? { ...kept } : {};
  } catch {
    return {};
  }
}

const projectKey = () => projectIdentity(useProject.getState().project) ?? "";

/** The shelf last shown in this project. */
function storedShelf(): DesignShelf | null {
  const shelf = storedShelves()[projectKey()];
  return shelf === "built" || shelf === "next" ? shelf : null;
}

/** The shelf the list shows: for the first time Coming Next when something is on it. */
export const shelfOf = (s: Pick<DesignUi, "book" | "shelf">): DesignShelf =>
  s.shelf ?? (s.book && pagesOn(s.book, "next").length ? "next" : "built");

function keepShelf(shelf: DesignShelf) {
  try {
    localStorage.setItem(SHELF_KEY, JSON.stringify({ ...storedShelves(), [projectKey()]: shelf }));
  } catch {
    // Kept for this window only.
  }
}

/** Shows a shelf, all of it unless one of its pages is on the canvas; of Built its first page. */
export function showShelf(shelf: DesignShelf) {
  const s = get();
  const shown = s.book?.pages.find((p) => p.id === pageOf(s));
  keepShelf(shelf);
  set({
    view: "canvas",
    shelf,
    finding: null,
    renaming: null,
    ...(shown?.shelf === shelf ? {} : { page: null, feature: null, cameFrom: null, options: false, ...CLEAR }),
  });
}

// ---------------------------------------------------------------------------
// The book

let reading: Promise<void> | null = null;
let after: Promise<void> | null = null;
let wanted = false;

/** The stamp of a project without a book. */
const NO_BOOK = "";

async function read(): Promise<void> {
  const root = useProject.getState().project?.root;
  try {
    const { stamp, book } = await factoryClient().design(get().book ? get().stamp : null);
    if (useProject.getState().project?.root !== root) return;
    if (stamp === NO_BOOK) set({ book: undefined, stamp, error: null });
    else if (book) set((s) => ({ book, stamp, error: null, shelf: s.shelf ?? storedShelf() }));
    else set({ error: null });
  } catch (e) {
    // A host of an earlier version has no book to show before the factory is there.
    if (useFactory.getState().factory === null && isErrorKind(e, "unavailable"))
      return set({ book: undefined, stamp: NO_BOOK, error: null });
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
    if (wanted && s.factory !== undefined && s.factory?.revision !== before.factory?.revision) void loadBook();
  });
  // Without a factory nobody says that the files changed.
  const onFocus = () => {
    if (wanted && useFactory.getState().factory === null) void loadBook();
  };
  window.addEventListener("focus", onFocus);
  // Approvals and stories are kept without a factory too, and an agent may write them.
  const offChanged = onIdeEvent("factoryChanged", onFocus);
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    set({ ...FRESH, commentsShown: get().commentsShown });
    if (wanted) void loadBook();
  });
  return () => {
    offFactory();
    offChanged();
    window.removeEventListener("focus", onFocus);
    offProject();
    wanted = false;
  };
}

/** Why the book can only be read: there is no factory to take a change. */
export const onlyToRead = (): string | undefined =>
  useFactory.getState().factory === null
    ? tx("Start the factory first. Until then the design book can only be read.")
    : undefined;

/** Answers a press on something that is off: why nothing happened, and the way to Work when a factory is missing. */
export function sayWhyOff(why: string): void {
  const { factorySetup, factoryKept } = getContext();
  const leads = why === onlyToRead() && (factorySetup || factoryKept);
  notifications().notify({
    level: "info",
    key: "factory.design.off",
    title: tx("The design book was not changed"),
    body: why,
    verbatim: true,
    userInitiated: true,
    ...(leads && { actions: [{ label: tx("Open the Board"), run: () => void executeAction("factory.board.open") }] }),
  });
}

function saysOnlyToRead(): boolean {
  const why = onlyToRead();
  if (why !== undefined) sayWhyOff(why);
  return why !== undefined;
}

/** One change of the design; the book is current again when it resolves. */
export async function change(action: FactoryAction): Promise<FactoryReceipt | null> {
  if (saysOnlyToRead()) return null;
  const receipt = await act(action);
  if (receipt) await loadBook();
  return receipt;
}

/** Chooses between the options of a page, also without a factory. A refusal is shown and `false` returned. */
export async function choose(page: string, option: string, note: string | null = null): Promise<boolean> {
  if (useFactory.getState().factory !== null)
    return (await change({ type: "designChoose", page, option, note })) !== null;
  try {
    await factoryClient().designChoose(page, option, note);
  } catch (e) {
    refused(tx("The design book was not changed"), e);
    return false;
  }
  await loadBook();
  return true;
}

/** One drawing that the host copies or brings back; a refusal is shown and `null` returned. */
export async function draw(request: DesignDrawRequest): Promise<FactoryReceipt | null> {
  if (saysOnlyToRead()) return null;
  let receipt: FactoryReceipt;
  try {
    receipt = await factoryClient().draw(request);
  } catch (e) {
    refused(tx("The drawing was not changed"), e);
    return null;
  }
  await refreshFactory();
  await loadBook();
  return receipt;
}

/** Reads the project's own colours, type and spacing into the book, also without a factory; `null`, or why not. */
export async function readFoundations(): Promise<string | null> {
  try {
    await factoryClient().foundations();
  } catch (e) {
    return worded(e instanceof Error ? e.message : String(e));
  }
  if (useFactory.getState().factory) await refreshFactory();
  await loadBook();
  return null;
}

// ---------------------------------------------------------------------------
// Filling Built

export const isCapturing = () => get().asking || useDesignCapture.getState().job !== null;

/** Draws the built screens anew, all of them without names; with `find` the product's links are followed first. */
export async function capture(screens: readonly string[] = [], find = false) {
  if (isCapturing() || saysOnlyToRead()) return;
  set({ asking: true, uncaptured: null, putAway: useDesignCapture.getState().last, accepted: [] });
  try {
    await factoryClient().capture({ screens: [...screens], find });
  } catch (e) {
    set({ uncaptured: e instanceof Error ? e.message : String(e) });
  } finally {
    set({ asking: false });
  }
}

type LeftOutPlace = Pick<DesignCaptured["refused"][number], "spot" | "line">;

export const leftKey = ({ spot, line }: LeftOutPlace) => `${spot}:${line}`;

/** The host looks up what stands there; the window never has it. */
export async function acceptSample(at: LeftOutPlace): Promise<boolean> {
  if (!(await change({ type: "designSampleAdd", spot: at.spot, line: at.line }))) return false;
  set((s) => ({ accepted: [...s.accepted, leftKey(at)] }));
  return true;
}

/** Opens the box beside the bar of Built. */
export function askBuiltBy() {
  showShelf("built");
  set({ filling: true });
}

// ---------------------------------------------------------------------------
// Moving around

/** No page: a feature is shown, or a whole shelf. */
export const NO_PAGE = "";

const CLEAR = {
  selection: [],
  comment: null,
  writing: null,
  compare: null,
  telling: false,
} satisfies Partial<DesignUi>;

export function pageOf(s: Pick<DesignUi, "book" | "page" | "shelf">): string {
  const pages = s.book?.pages ?? [];
  if (s.page !== null && (s.page === WHOLE_BOOK || pages.some((p) => p.id === s.page))) return s.page;
  if (!pages.length) return WHOLE_BOOK;
  if (shelfOf(s) === "next") return NO_PAGE;
  // In the order of the list.
  return groupsOn(s.book!, "built").flatMap((g) => g.pages)[0]?.id ?? NO_PAGE;
}

/** The feature the canvas shows whole; `undefined` on one design, on the whole shelf and on Built. */
export function shownFeature(s: Pick<DesignUi, "book" | "page" | "shelf" | "feature">): Feature | undefined {
  if (!s.book || s.feature === null || shelfOf(s) !== "next" || pageOf(s) !== NO_PAGE) return undefined;
  return featuresOn(s.book).find((f) => f.id === s.feature);
}

export const shownPage = (s: DesignUi): DesignPage | undefined => s.book?.pages.find((p) => p.id === pageOf(s));

/** Whether the canvas shows the options of `page` instead of its frames. */
export function showsOptions(s: Pick<DesignUi, "book" | "page" | "shelf" | "options">): boolean {
  const page = s.book?.pages.find((p) => p.id === pageOf(s));
  return !!page?.choice && (isToChoose(page) || s.options);
}

export function openPage(page: string, options = false) {
  const shelf = get().book?.pages.find((p) => p.id === page)?.shelf;
  if (shelf && shelf !== get().shelf) keepShelf(shelf);
  set({ view: "canvas", page, options, cameFrom: null, ...(shelf ? { shelf } : {}), ...CLEAR });
}

const showNext = (over: Pick<DesignUi, "feature" | "cameFrom">) => {
  keepShelf("next");
  set({ view: "canvas", shelf: "next", page: null, options: false, ...CLEAR, ...over });
};

/** Shows a whole feature. `up`: from one of its designs, which stays in view and in focus. */
export function openFeature(feature: string, up = false) {
  const { page } = get();
  showNext({ feature, cameFrom: up ? page : null });
}

/** Shows all of Coming Next, with what is left for it in view and in focus. */
export function openShelf() {
  const s = get();
  const from = shownFeature(s)?.id ?? (s.book && featureOf(s.book, pageOf(s))?.id) ?? null;
  showNext({ feature: null, cameFrom: from });
}

/** Shows only one kind of designs in the list and on the canvas; the same one again shows all. */
export const showOnly = (only: Show | null) => set((s) => ({ only: s.only === only ? null : only }));

/** Shows a frame, by its name or by that of one of its states. */
export function openFrame(spot: string) {
  const [page = "", name, state] = spot.split("/");
  const frame = get().book?.frames.find((f) => f.id === `${page}/${name}`);
  if (!frame) return;
  openPage(frame.page);
  if (state) showState(frame.id, state);
  set({ selection: [frame.id] });
}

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
  if (comment.frame !== null && comment.frameState !== null) showState(comment.frame, comment.frameState);
  set({ comment: comment.id, writing: null, tool: "select", selection: comment.frame === null ? [] : [comment.frame] });
}

export const setView = (page: string, view: View) => set((s) => ({ views: { ...s.views, [page]: view } }));

/** The page an action is about: the one named, the one with the cursor when the list has the keyboard, else the one shown. */
export function pageNow(named?: string | null): DesignPage | undefined {
  const s = get();
  // On a row of the list that is no page there is none: the one shown must not be taken for it.
  const id = named ?? (getContext().factoryDesignList ? s.listed : pageOf(s));
  return s.book?.pages.find((p) => p.id === id);
}

// ---------------------------------------------------------------------------
// States

export const showState = (frame: string, state: string) => set((s) => ({ states: { ...s.states, [frame]: state } }));

/** The frame an action is about: the one selected, else the only one on the page. */
export function frameNow(s: DesignUi = get()): DesignFrame | undefined {
  const page = shownPage(s);
  if (!s.book || !page) return undefined;
  const frames = showsOptions(s) ? s.book.frames.filter((f) => f.page === page.id) : framesOn(s.book, page);
  if (s.selection.length === 1) return frames.find((f) => f.id === s.selection[0]);
  return !s.selection.length && frames.length === 1 ? frames[0] : undefined;
}

/** The name of what a frame shows now. */
export const spotNow = (frame: DesignFrame, s: DesignUi = get()) => spotOf(frame, stateOf(frame, s.states[frame.id]));

export function stepState(by: 1 | -1) {
  const frame = frameNow();
  if (!frame || frame.states.length < 2) return;
  const at = frame.states.indexOf(stateOf(frame, get().states[frame.id])!);
  showState(frame.id, frame.states[(at + by + frame.states.length) % frame.states.length]!.id);
}

/** Lays a state beside the built one it was copied from, or puts that away again. */
export function toggleChanges(frame: DesignFrame) {
  const s = get();
  const state = stateOf(frame, s.states[frame.id]);
  if (s.compare?.of === "built") set({ compare: null });
  else if (state?.from) set({ compare: { of: "built", id: spotOf(frame, state) } });
}

/** Draws all states of a frame under it, or puts them away again. */
export const toggleSpread = (frame: string) =>
  set(({ spread }) => ({ spread: spread.includes(frame) ? spread.filter((f) => f !== frame) : [...spread, frame] }));

// ---------------------------------------------------------------------------
// Moving frames

let sending: Promise<void> = Promise.resolve();

/**
 * Moves frames at once on screen, then asks the factory in one change. A refused move goes back to
 * where the record has the frames; one moved again before its turn is only sent with its last place.
 */
export function moveFrames(to: Readonly<Record<string, Point>>): Promise<void> {
  set((s) => ({ moves: { ...s.moves, ...to } }));
  const still = () => Object.entries(to).filter(([frame, place]) => get().moves[frame] === place);
  sending = sending.then(async () => {
    const moves = still().map(([frame, { x, y }]) => ({ frame, x, y }));
    if (!moves.length) return;
    await change({ type: "designFramesMove", moves });
    const done = new Set(still().map(([frame]) => frame));
    set((s) => ({ moves: Object.fromEntries(Object.entries(s.moves).filter(([frame]) => !done.has(frame))) }));
  });
  return sending;
}

export const placed = (frame: DesignFrame, moves: DesignUi["moves"]): DesignFrame => {
  const to = moves[frame.id];
  return to ? { ...frame, x: to.x, y: to.y } : frame;
};

// ---------------------------------------------------------------------------
// Pages and frames of Coming Next

const pageChange = (page: string, over: Partial<DesignPageChange>) =>
  change({
    type: "designPageChange",
    page,
    change: { title: null, group: null, rows: null, copySettled: null, ...over },
  });

export const setPageRows = (page: string, rows: DesignPageChange["rows"]) => pageChange(page, { rows });

/** Of a page that was changed on both sides both copies stay; it is not said again. */
export const settleCopy = (page: string) => pageChange(page, { copySettled: true });

export const changeFrame = (frame: string, over: Partial<DesignFrameChange>) =>
  change({
    type: "designFrameChange",
    frame,
    change: {
      title: null,
      caption: null,
      row: null,
      option: null,
      becomes: null,
      width: null,
      height: null,
      states: null,
      ...over,
    },
  });

/** A new page in the feature that is shown, with its name open for typing. */
export async function addPage() {
  const s = get();
  const shown = shownPage(s);
  const receipt = await change({
    type: "designPageAdd",
    title: tx("New page"),
    group: shown?.shelf === "next" ? shown.group : (shownFeature(s)?.group?.id ?? null),
  });
  if (!receipt?.made) return;
  setNarrow(false);
  openPage(receipt.made);
  set({ finding: null, renaming: receipt.made });
}

export async function addGroup() {
  const { book } = get();
  if (!book) return;
  const id = `group-${crypto.randomUUID().slice(0, 8)}`;
  if (!(await change({ type: "designGroups", groups: [...book.groups, { id, title: tx("New group") }] }))) return;
  setNarrow(false);
  showShelf("next");
  set({ renaming: id });
}

/** Ends typing a name. Nothing is asked when it is empty or as before. `toList` gives the list the keyboard. */
export async function rename(id: string, title: string | null, toList: boolean) {
  set((s) => ({ renaming: null, toList: s.toList + (toList ? 1 : 0) }));
  const { book } = get();
  const name = title?.trim();
  if (!book || !name) return;
  const page = book.pages.find((p) => p.id === id);
  if (page) {
    if (page.title !== name) await pageChange(id, { title: name });
  } else if (book.groups.some((g) => g.id === id && g.title !== name))
    await change({ type: "designGroups", groups: book.groups.map((g) => (g.id === id ? { ...g, title: name } : g)) });
}

/** Git has what was committed, so a question is enough; without a drawing there is nothing to lose. */
const mayRemove = async (title: string, drawn: boolean) =>
  !drawn ||
  (await confirm({
    title: tx("Remove from Coming Next"),
    message: tx`Remove “${title}”? Git keeps what was committed.`,
    ok: "Remove",
  }));

export async function removePage(id: string) {
  const { book } = get();
  const page = book?.pages.find((p) => p.id === id);
  if (!book || page?.shelf !== "next") return;
  const drawn = book.frames.some((f) => f.page === id && f.states.some((s) => s.digest !== null));
  if (!(await mayRemove(page.title, drawn))) return;
  const order = groupsOn(book, "next").flatMap((g) => g.pages.map((p) => p.id));
  const at = order.indexOf(id);
  if (!(await change({ type: "designPageRemove", page: id }))) return;
  const next = order[at + 1] ?? order[at - 1];
  if (get().page === id) {
    if (next) openPage(next);
    else set({ page: null, ...CLEAR });
  }
  set((s) => ({ toList: s.toList + 1 }));
}

/** Who wants a feature, and why; nothing is asked when it is as before. The refusal is shown and `false` returned. */
export async function tellStory(feature: Feature, sentence: string): Promise<boolean> {
  const story = sentence.trim();
  if (!feature.group || story === (storyOf(feature) ?? "")) return true;
  try {
    await factoryClient().designStory(feature.group.id, story);
  } catch (e) {
    refused(tx("The factory did not take the change"), e);
    return false;
  }
  await loadBook();
  return true;
}

export async function removeGroup(id: string) {
  const { book } = get();
  if (book) await change({ type: "designGroups", groups: book.groups.filter((g) => g.id !== id) });
}

/** Removes a frame at once; the notification puts it back. */
export async function removeFrame({ id, page, title }: DesignFrame) {
  // Asked for before the change, so that it is of the project the frame is in.
  const undo = onlyHere(() => void putBack(page, id));
  const project = projectKey();
  // Loaded when it is pressed: the canvas is built on this file.
  const goThere = async () => {
    const { openLargeCanvas } = await import("./canvasApi");
    if (projectKey() === project) await openLargeCanvas({ at: "design", design: page }, { choose: true, focus: true });
  };
  if (!(await change({ type: "designFrameRemove", frame: id, state: null }))) return;
  notifications().notify({
    level: "info",
    key: `factory.design.removed.${id}`,
    title: tx`Removed “${title}”.`,
    verbatim: true,
    userInitiated: true,
    system: false,
    actions: [
      { label: tx("Undo"), undo: true, run: undo },
      { label: tx("Go There"), run: () => void goThere() },
    ],
  });
}

/** A refusal is shown by `change`. */
async function putBack(page: string, frame: string) {
  if (await change({ type: "designPutBack", page, frame })) openFrame(frame);
}

/** A state has no way back but Git, so this one asks. */
export async function removeState(frame: DesignFrame, { id, title, digest }: DesignFrameState) {
  if (await mayRemove(`${frame.title}, ${title}`, digest !== null))
    await change({ type: "designFrameRemove", frame: frame.id, state: id });
}

/** Puts a page before or after another, or at an end of a group; the pages of that group are told in their new order. */
export async function placePage(id: string, group: string | null, before: string | null) {
  const { book } = get();
  if (!book || !isEditable(book.pages.find((p) => p.id === id))) return;
  const there = (groupsOn(book, "next").find((g) => (g.group?.id ?? null) === group)?.pages ?? []).map((p) => p.id);
  const pages = there.filter((p) => p !== id);
  pages.splice(before === null ? pages.length : pages.indexOf(before), 0, id);
  if (pages.join() !== there.join()) await change({ type: "designPagesOrder", pages, group });
}

/** One place up or down; past the end of its group a page goes on in the next one. */
export async function stepPage(id: string, by: 1 | -1) {
  const { book } = get();
  if (!book) return;
  const groups = groupsOn(book, "next");
  const at = groups.findIndex((g) => g.pages.some((p) => p.id === id));
  if (at < 0) return;
  const pages = groups[at]!.pages.map((p) => p.id);
  const to = pages.indexOf(id) + by;
  const beside = groups[at + by];
  if (to >= 0 && to < pages.length)
    await placePage(id, groups[at]!.group?.id ?? null, by < 0 ? pages[to]! : (pages[to + 1] ?? null));
  else if (beside) await placePage(id, beside.group?.id ?? null, by < 0 ? null : (beside.pages[0]?.id ?? null));
}

/** Moves a group before or after another. */
export async function placeGroup(id: string, target: string, position: "before" | "after") {
  const { book } = get();
  const group = book?.groups.find((g) => g.id === id);
  if (!book || !group || id === target) return;
  const groups = book.groups.filter((g) => g.id !== id);
  groups.splice(groups.findIndex((g) => g.id === target) + (position === "after" ? 1 : 0), 0, group);
  await change({ type: "designGroups", groups });
}

/** Starts a design from what is built: a new page with `frames` in all their states, which is then shown. */
export async function copyToNext(title: string, frames: readonly DesignFrame[]) {
  let page: string | null = null;
  for (const frame of frames) {
    // The first copy makes the page, the others go on it.
    // oxlint-disable-next-line no-await-in-loop
    const receipt: FactoryReceipt | null = await draw({
      type: "copy",
      from: frame.id,
      allStates: true,
      page,
      title: page === null ? title : null,
    });
    if (!receipt) break;
    page ??= receipt.made?.split("/")[0] ?? null;
    if (page === null) break;
  }
  if (page !== null) openPage(page);
}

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
  const on = get().book?.frames.find((f) => f.id === frame);
  // A frame with one state needs no word about it: the comment stays when a second one is drawn.
  const frameState = on && on.states.length > 1 ? (stateOf(on, get().states[on.id])?.id ?? null) : null;
  const receipt = await change({ type: "designComment", page, frame, frameState, x, y, text });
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
