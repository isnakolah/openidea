/** How the board was left, per project: coming back to Work shows it the same way. */
import { create } from "zustand";
import type { TaskState } from "@/platform/ipc";
import { NO_FILTER, type BoardFilter } from "./model";

export interface BoardView {
  filter: BoardFilter;
  /** The search field is open (it can be open and empty). */
  searching: boolean;
  selected: number | null;
  /** All versions are listed in Done. */
  allDone: boolean;
  /** What was delivered before the factory is listed below them. */
  allEarlier: boolean;
  /** Every planned card is listed on the first board. */
  allPlanned: boolean;
  /** The page about the last restart stands in place of the board. */
  resume: boolean;
}

const FRESH: BoardView = {
  filter: NO_FILTER,
  searching: false,
  selected: null,
  allDone: false,
  allEarlier: false,
  allPlanned: false,
  resume: false,
};

const useViews = create<Record<string, BoardView>>(() => ({}));

export const viewOf = (project: string): BoardView => useViews.getState()[project] ?? FRESH;
export const useBoardView = (project: string): BoardView => useViews((s) => s[project] ?? FRESH);

export const setView = (project: string, change: Partial<BoardView>) =>
  useViews.setState((s) => ({ [project]: { ...(s[project] ?? FRESH), ...change } }));

export const setFilter = (project: string, change: Partial<BoardFilter>) =>
  setView(project, { filter: { ...viewOf(project).filter, ...change } });

const scrolls = new Map<string, number>();

/** Scrolling is remembered apart: nothing on screen is drawn again for it. */
export const keepScroll = (project: string, lane: TaskState, top: number) =>
  void scrolls.set(`${project}/${lane}`, top);
export const keptScroll = (project: string, lane: TaskState) => scrolls.get(`${project}/${lane}`) ?? 0;
