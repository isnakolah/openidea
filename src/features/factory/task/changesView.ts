/** What the Changes view shows: the try and the file it is at, and what stands on their lines. */
import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import type { DiffData } from "@/features/vcs/diffInput";
import { keepByProject } from "../store";
import { useTaskSubViewAt, type TaskSubViewAt } from "./taskViews";

interface ChangesViewState {
  comments: boolean;
  /** Threads that are resolved or closed too. */
  resolved: boolean;
  coverage: boolean;
  /** The files of each commit under their folders. */
  byDirectory: boolean;
}

const BY_DIRECTORY = "openidea.factory.changes.byDirectory";

export const useChangesView = create<ChangesViewState>(() => ({
  comments: true,
  resolved: false,
  coverage: false,
  byDirectory: globalThis.localStorage?.getItem(BY_DIRECTORY) === "1",
}));

export const toggleComments = () => useChangesView.setState((s) => ({ comments: !s.comments }));
export const toggleCoverage = () => useChangesView.setState((s) => ({ coverage: !s.coverage }));
export function toggleByDirectory() {
  const byDirectory = !useChangesView.getState().byDirectory;
  useChangesView.setState({ byDirectory });
  globalThis.localStorage?.setItem(BY_DIRECTORY, byDirectory ? "1" : "0");
}
/** Threads show on their lines only while the comments do. */
export const toggleResolved = () =>
  useChangesView.setState((s) => (s.resolved && s.comments ? { resolved: false } : { resolved: true, comments: true }));

/** Where in a task's changes the reader is. */
export interface ChangesPlace {
  /** The question whose proposed change is shown; `null`: the task's own changes, also while a proposal waits. */
  decision?: string | null;
  /** The try that was asked for; without one it is the task's current try. */
  letter?: string;
  /** The try it is compared with; `null`: where the work started. */
  against: string | null;
  grant?: string;
  /** The file, as the change names it or as a link did. */
  path?: string;
  /** The commit in which the file is looked at, where commits are listed. */
  commit?: string | null;
  /** 1-based. */
  line?: number;
  reveal?: DiffData["reveal"];
  /** Counts what links asked for: asking twice for a line goes there twice. */
  turn: number;
  /** The reader came back: the file opens where the caret was. */
  back?: boolean;
}

/** What a link can ask the Changes view for. */
export interface ChangesAt extends TaskSubViewAt {
  /** The question whose proposed change is shown, whatever else the task has. */
  decision?: string;
}

interface Kept {
  /** The last request that was followed. */
  asked: ChangesAt | null;
  place: ChangesPlace;
}

let kept = new Map<number, Kept>();
keepByProject(
  () => kept,
  (was) => void (kept = was ?? new Map<number, Kept>()),
);

/** Forgets every task's place (tests). */
export const forgetPlaces = () => kept.clear();

function comeBack(task: number): Kept {
  const was = kept.get(task);
  if (!was) return { asked: null, place: { against: null, turn: 0 } };
  return { ...was, place: { ...was.place, line: undefined, reveal: undefined, back: true } };
}

function follow({ place }: Kept, asked: ChangesAt | null, current?: string): Kept {
  if (asked?.decision) return { asked, place: { decision: asked.decision, against: null, turn: place.turn + 1 } };
  if (!asked || (asked.path ?? asked.letter ?? asked.grant ?? asked.against) == null) return { asked, place };
  const { against = null, grant, path, line } = asked;
  // A link to the newest try goes on to the next one with it.
  const letter = asked.letter === current && !grant ? undefined : asked.letter;
  return { asked, place: { letter, against, grant, path, line, turn: place.turn + 1 } };
}

/** The place in the changes of `task`: what a link asked for, else where the reader left it. */
export function useChangesPlace(task: number, current?: string): [ChangesPlace, (to: Partial<ChangesPlace>) => void] {
  const at: ChangesAt | null = useTaskSubViewAt(task);
  const [now, setNow] = useState(() => comeBack(task));
  const shown = at === now.asked ? now : follow(now, at, current);
  if (shown !== now) setNow(shown);
  useEffect(() => void kept.set(task, now), [task, now]);
  const go = useCallback(
    (to: Partial<ChangesPlace>) =>
      setNow((n) => ({ ...n, place: { ...n.place, line: undefined, reveal: undefined, back: false, ...to } })),
    [],
  );
  return [shown.place, go];
}
