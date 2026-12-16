/** What the request dock of each chat shows, kept while the user looks at another chat. */
import { create } from "zustand";

export interface DockState {
  /** The request shown; it stays until answered or the user picks another. */
  current: string | null;
  /** The round of requests being answered, in arrival order: what "2 of 5 answered" counts. */
  round: readonly string[];
  /** Answers of requests that leave no trace in the conversation (another feature's). */
  given: ReadonlyMap<string, { title: string; answer: string }>;
  folded: boolean;
  /** The whole list, answered ones included, is open. */
  listed: boolean;
}

const EMPTY: DockState = {
  current: null,
  round: [],
  given: new Map(),
  folded: false,
  listed: false,
};

export const useDocks = create<{ byTask: ReadonlyMap<string, DockState> }>(() => ({ byTask: new Map() }));

export const dockOf = (task: string): DockState => useDocks.getState().byTask.get(task) ?? EMPTY;
export const useDock = (task: string): DockState => useDocks((s) => s.byTask.get(task) ?? EMPTY);

export function updateDock(task: string, patch: Partial<DockState>) {
  useDocks.setState((s) => ({
    byTask: new Map(s.byTask).set(task, {
      ...(s.byTask.get(task) ?? EMPTY),
      ...patch,
    }),
  }));
}

/** Brings a request up above the message box. */
export function showRequest(task: string, id: string) {
  updateDock(task, { current: id, folded: false, listed: false });
}

/** Puts the "5 requests answered" line away: the user dismissed it or wrote the next message. */
export function clearRound(task: string) {
  if (useDocks.getState().byTask.has(task)) updateDock(task, { round: [], given: new Map(), listed: false });
}
