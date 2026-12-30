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
import type { CanvasPlace, FlyOptions } from "./canvasApi";
import { storyOf, type Feature, type Wanted } from "./features";
import { groupsOn, isEditable, isToChoose, pagesOn, spotOf, stateOf, WHOLE_BOOK } from "./model";
import type { PlacedFrame } from "./place";
import { placementOf } from "./placement";
import type { Show } from "./standing";

export type DesignView = "book" | "canvas" | "history";
export type CommentFilter = "open" | "resolved" | "all";

/**
 * What is compared: an entry or a state beside an earlier drawing of it, or a state beside the built
 * one it was copied from. `digest` picks the earlier one, `atMs` the one of that time.
 */
export type Compare =
  | { of: "entry" | "state"; id: string; digest: string | null; atMs?: number | null }
  | { of: "built"; id: string };

/** Where a comment is, and on which state of its frame. */
type CommentPlace = Anchor & { state?: string | null };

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
  /** The page the canvas is at: of the chosen frame, else of the design at the top. */
  page: string | null;
  /** The feature the canvas was sent to while it is at no page. */
  feature: string | null;
  /** Where the large canvas goes as soon as it can. */
  going: { place: CanvasPlace; options: Omit<FlyOptions, "canvas"> } | null;
  /** Where the canvas was when the search in the list began. */
  searchedFrom: CanvasPlace | null;
  /** The only kind of designs the list shows; the others stand back on the canvas. */
  only: Show | null;
  /** The feature whose story is being typed. */
  telling: string | null;
  /** A decided page shows its options again. */
  options: boolean;
  tool: "select" | "comment";
  /** The frames chosen on the canvas, by their keys in the placement. */
  selection: readonly string[];
  comment: string | null;
  /** Where a comment is being written; `on` is the key of the frame its box stands at. */
  writing: (CommentPlace & { page: string; on: string | null }) | null;
  /** Which state each frame shows where only one is shown; the first one when it is not here. */
  states: Readonly<Record<string, string>>;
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
  view: "canvas",
  kind: "colour",
  entry: null,
  shelf: null,
  page: null,
  feature: null,
  going: null,
  searchedFrom: null,
  only: null,
  telling: null,
  options: false,
  tool: "select",
  selection: [],
  comment: null,
  writing: null,
  states: {},
  listed: null,
  finding: null,
  renaming: null,
  making: null,
  picked: null,
  approving: false,
  toList: 0,
  compare: null,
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

/** Goes to the first design of a shelf. */
export function showShelf(shelf: DesignShelf) {
  keepShelf(shelf);
  set({ ...NO_SEARCH, shelf, page: null, feature: null, options: false, renaming: null, ...CLEAR });
  goTo({ at: shelf === "built" ? "built" : "top" });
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
  telling: null,
} satisfies Partial<DesignUi>;

/** The search in the list is over, and nothing goes back to where it began. */
const NO_SEARCH = { finding: null, searchedFrom: null } satisfies Partial<DesignUi>;

/** Sends the large canvas to a place: now when it is on screen, else as soon as it is and the book is read. */
export const goTo = (place: CanvasPlace, options: Omit<FlyOptions, "canvas"> = {}) =>
  set({ view: "canvas", going: { place, options } });

export function pageOf(s: Pick<DesignUi, "book" | "page" | "shelf">): string {
  const pages = s.book?.pages ?? [];
  if (s.page !== null && (s.page === WHOLE_BOOK || pages.some((p) => p.id === s.page))) return s.page;
  if (!pages.length) return WHOLE_BOOK;
  if (shelfOf(s) === "next") return NO_PAGE;
  // In the order of the list.
  return groupsOn(s.book!, "built").flatMap((g) => g.pages)[0]?.id ?? NO_PAGE;
}

export const shownPage = (s: DesignUi): DesignPage | undefined => s.book?.pages.find((p) => p.id === pageOf(s));

/** Whether the canvas shows the options of `page` instead of its frames. */
export function showsOptions(s: Pick<DesignUi, "book" | "page" | "shelf" | "options">): boolean {
  const page = s.book?.pages.find((p) => p.id === pageOf(s));
  return !!page?.choice && (isToChoose(page) || s.options);
}

/** Goes to a design and chooses its frame. */
export function openPage(page: string, options = false) {
  const shelf = get().book?.pages.find((p) => p.id === page)?.shelf;
  if (shelf && shelf !== get().shelf) keepShelf(shelf);
  set({ page, options, ...(shelf ? { shelf } : {}), ...CLEAR });
  goTo(page === WHOLE_BOOK ? { at: "top" } : { at: "design", design: page }, { choose: true });
}

/** Goes to the start of a feature. */
export function openFeature(feature: string) {
  keepShelf("next");
  set({ shelf: "next", page: null, feature, options: false, ...CLEAR });
  goTo({ at: "band", band: `coming:${feature}` });
}

/** Shows only one kind of designs in the list; the same one again shows all. */
export const showOnly = (only: Show | null) => set((s) => ({ only: s.only === only ? null : only }));

/** Shows a frame, by its name or by that of one of its states. */
export function openFrame(spot: string) {
  const [page, name] = spot.split("/");
  if (!get().book?.frames.some((f) => f.id === `${page}/${name}`)) return;
  openPage(page!);
  goTo({ at: "spot", spot }, { choose: true });
}

export const openEntry = (entry: string | null, kind?: DesignKind) =>
  set({ view: "book", entry, compare: null, ...(kind ? { kind } : {}) });

/** Goes to an entry: to its frame among the pages, else to its own place in the book. */
export function openOnCanvas(entryId: string) {
  const { book } = get();
  const entry = book?.entries.find((e) => e.id === entryId);
  const frame = book?.frames.find((f) => f.id === entry?.frame && book.pages.some((p) => p.id === f.page));
  if (frame) return openFrame(frame.id);
  set(CLEAR);
  goTo({ at: "design", design: `entry:${entryId}` }, { choose: true });
}

/** Opens a comment at its pin, which comes into view. */
export function openComment(id: string | null) {
  const comment = get().book?.comments.find((c) => c.id === id);
  if (!comment) return set({ comment: null });
  if (comment.frame !== null && comment.frameState !== null) showState(comment.frame, comment.frameState);
  set({ view: "canvas", compare: null, comment: comment.id, writing: null, tool: "select" });
}

/** The page an action is about: the one named, the one with the cursor when the list has the keyboard, else that of the chosen frame. */
export function pageNow(named?: string | null): DesignPage | undefined {
  const s = get();
  // On a row of the list that is no page there is none: the one chosen must not be taken for it.
  const id = named ?? (getContext().factoryDesignList ? s.listed : lastChosen(s)?.design);
  return s.book?.pages.find((p) => p.id === id);
}

// ---------------------------------------------------------------------------
// States

export const showState = (frame: string, state: string) => set((s) => ({ states: { ...s.states, [frame]: state } }));

const lastChosen = ({ book, selection }: Pick<DesignUi, "book" | "selection">): PlacedFrame | undefined => {
  const key = selection.at(-1);
  return book && key !== undefined ? placementOf(book).frameByKey.get(key) : undefined;
};

/** The frame an action is about: that of the only one chosen. */
export function frameNow(s: DesignUi = get()): DesignFrame | undefined {
  const id = s.selection.length === 1 ? lastChosen(s)?.frame : null;
  return id == null ? undefined : s.book?.frames.find((f) => f.id === id);
}

/** The state of a frame an action is about: the chosen one. */
export function stateNow(frame: DesignFrame, s: DesignUi = get()): DesignFrameState | undefined {
  const chosen = lastChosen(s);
  return stateOf(frame, chosen?.frame === frame.id ? chosen.state : s.states[frame.id]);
}

export const spotNow = (frame: DesignFrame, s: DesignUi = get()) => spotOf(frame, stateNow(frame, s));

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

/** A new page in the feature the canvas is at, with its name open for typing. */
export async function addPage() {
  const s = get();
  const shown = shownPage(s);
  const receipt = await change({
    type: "designPageAdd",
    title: tx("New page"),
    group: shown?.shelf === "next" ? shown.group : s.book?.groups.some((g) => g.id === s.feature) ? s.feature : null,
  });
  if (!receipt?.made) return;
  setNarrow(false);
  openPage(receipt.made);
  set({ ...NO_SEARCH, renaming: receipt.made });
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
export function writeAt(page: string, anchor: CommentPlace, text?: string, on: string | null = null) {
  if (text !== undefined && !useFactory.getState().drafts[newCommentDraft(page)]) setDraft(newCommentDraft(page), text);
  set({ writing: { ...anchor, page, on }, comment: null });
}

export async function sendComment(text: string): Promise<boolean> {
  const { writing } = get();
  if (!writing) return false;
  const { page, frame, state, x, y } = writing;
  const on = get().book?.frames.find((f) => f.id === frame);
  // A frame with one state needs no word about it: the comment stays when a second one is drawn.
  const frameState = on && on.states.length > 1 ? (stateOf(on, state ?? get().states[on.id])?.id ?? null) : null;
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
