/** How the board was left, per project: coming back to Work shows it the same way. */
import { create } from "zustand";
import type { TaskState } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import { sectionOf, type SectionId } from "../manage/sections";
import { NO_FILTER, type BoardFilter } from "./model";
import type { WorkView } from "./workViews";

export interface BoardView {
  /** The view of the Work tab. */
  view: WorkView;
  /** The section the Factory view was left at. */
  section: SectionId;
  filter: BoardFilter;
  /** The search field is open (it can be open and empty). */
  searching: boolean;
  selected: number | null;
  /** Done stands open as a column; closed it is a strip with its count. */
  doneOpen: boolean;
  /** A new card is being written. */
  adding: boolean;
  /** What was delivered before the factory is listed in Done. */
  allEarlier: boolean;
  /** The page about the last restart stands in place of the board. */
  resume: boolean;
  /** By view: the page of it that was open when the person left, in place of the view itself. */
  pages: Partial<Record<WorkView, EditorInput>>;
}

const FRESH: BoardView = {
  view: "board",
  section: "health",
  filter: NO_FILTER,
  searching: false,
  selected: null,
  doneOpen: false,
  adding: false,
  allEarlier: false,
  resume: false,
  pages: {},
};

/** What is remembered over restarts; the rest lasts as long as the window. */
type Kept = Pick<BoardView, "view" | "section" | "doneOpen">;

const keyOf = (project: string) => `openidea.factory.board.${project}`;
const VIEWS: readonly string[] = ["board", "standup", "design", "browser", "health", "azure"] satisfies WorkView[];

function readKept(project: string): Kept {
  const kept: Kept = { view: FRESH.view, section: FRESH.section, doneOpen: FRESH.doneOpen };
  try {
    const stored = JSON.parse(localStorage.getItem(keyOf(project)) ?? "{}") as Partial<Record<keyof Kept, unknown>>;
    if (typeof stored.view === "string" && VIEWS.includes(stored.view)) kept.view = stored.view as WorkView;
    if (stored.section !== undefined) kept.section = sectionOf(stored.section);
    if (typeof stored.doneOpen === "boolean") kept.doneOpen = stored.doneOpen;
  } catch {
    // Unreadable: the board starts fresh.
  }
  return kept;
}

/** Read once per project, so that a view nobody changed yet is the same object each time. */
const first = new Map<string, BoardView>();
function firstOf(project: string): BoardView {
  let view = first.get(project);
  if (!view) first.set(project, (view = { ...FRESH, ...readKept(project) }));
  return view;
}

const useViews = create<Record<string, BoardView>>(() => ({}));

export const viewOf = (project: string): BoardView => useViews.getState()[project] ?? firstOf(project);
export const useBoardView = (project: string): BoardView => useViews((s) => s[project] ?? firstOf(project));

export function setView(project: string, change: Partial<BoardView>): void {
  const next = { ...viewOf(project), ...change };
  useViews.setState({ [project]: next });
  if (change.view === undefined && change.section === undefined && change.doneOpen === undefined) return;
  try {
    const kept: Kept = { view: next.view, section: next.section, doneOpen: next.doneOpen };
    localStorage.setItem(keyOf(project), JSON.stringify(kept));
  } catch {
    // Without storage it lasts as long as the window.
  }
}

/** `view` was last seen on `page`, or as itself. */
export function keepPage(project: string, view: WorkView, page: EditorInput | null): void {
  const { [view]: kept, ...others } = viewOf(project).pages;
  if (kept?.key !== page?.key) setView(project, { pages: page ? { ...others, [view]: page } : others });
}

export const setFilter = (project: string, change: Partial<BoardFilter>) =>
  setView(project, { filter: { ...viewOf(project).filter, ...change } });

const reviewKey = (root: string) => `openidea.factory.review.${root}`;

/** Whether the project in `root` opens pull requests: the columns are drawn before its record is read. */
export function keepReview(root: string, opens: boolean): void {
  try {
    if (opens) localStorage.setItem(reviewKey(root), "true");
    else localStorage.removeItem(reviewKey(root));
  } catch {
    // Without storage the column comes with the record.
  }
}
export function keptReview(root: string): boolean {
  try {
    return localStorage.getItem(reviewKey(root)) === "true";
  } catch {
    return false;
  }
}

const scrolls = new Map<string, number>();

/** Scrolling is remembered apart: nothing on screen is drawn again for it. */
export const keepScroll = (project: string, lane: TaskState, top: number) =>
  void scrolls.set(`${project}/${lane}`, top);
export const keptScroll = (project: string, lane: TaskState) => scrolls.get(`${project}/${lane}`) ?? 0;
