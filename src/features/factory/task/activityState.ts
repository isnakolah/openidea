/** What the person set in a task's activity: what it shows, how far back, and where the box writes to. */
import { create } from "zustand";
import type { TaskComment, TaskDetail } from "@/platform/ipc";
import { refOf } from "../shared/comments";
import { setDraft, useFactory } from "../store";
import type { StreamFilter } from "./stream";

/** Where the box writes to. */
export type Destination = "team" | "jira" | "pullRequest";

interface TaskActivityState {
  filter: StreamFilter;
  /** The beginning is unfolded. */
  whole: boolean;
  to: Destination;
  /** The person's words before Claude improved them. */
  own: string | null;
}

const FRESH: TaskActivityState = { filter: "all", whole: false, to: "team", own: null };

interface ActivityState {
  tasks: Readonly<Record<number, TaskActivityState>>;
  /** The box of a task that the keyboard goes to; `turn` makes asking twice count. */
  focus: { task: number; turn: number } | null;
  /** The person just wrote in this task: its end comes into view. */
  sent: { task: number; turn: number } | null;
}

export const useActivity = create<ActivityState>(() => ({ tasks: {}, focus: null, sent: null }));

export const activityOf = (task: number) => useActivity.getState().tasks[task] ?? FRESH;
export const useActivityOf = (task: number) => useActivity((s) => s.tasks[task] ?? FRESH);
export const setActivity = (task: number, change: Partial<TaskActivityState>) =>
  useActivity.setState((s) => ({ tasks: { ...s.tasks, [task]: { ...(s.tasks[task] ?? FRESH), ...change } } }));

/** Boxes on screen, by task: without one the words go through the conversation in the side window. */
const boxes = new Map<number, number>();

export function boxMounted(task: number): () => void {
  boxes.set(task, (boxes.get(task) ?? 0) + 1);
  return () => {
    const left = (boxes.get(task) ?? 1) - 1;
    if (left) boxes.set(task, left);
    else boxes.delete(task);
  };
}

/** Where the unsent words of a task's box are kept. */
export const boxPlace = (task: number) => `activity:${task}`;

/**
 * Puts `words` in the task's box for the team, after what is written there, and the keyboard
 * behind them. A box that is not on screen takes the keyboard when it is drawn.
 */
export function writeInBox(task: number, words: string): void {
  const place = boxPlace(task);
  const had = useFactory.getState().drafts[place] ?? "";
  if (!had.includes(words.trim())) setDraft(place, had.trim() ? `${had.trimEnd()}\n${words}` : words);
  setActivity(task, { to: "team" });
  useActivity.setState((s) => ({ focus: { task, turn: (s.focus?.turn ?? 0) + 1 } }));
}

/** Puts the keyboard in the task's box; false when none is on screen. */
export function focusBox(task: number): boolean {
  if (!boxes.has(task)) return false;
  useActivity.setState((s) => ({ focus: { task, turn: (s.focus?.turn ?? 0) + 1 } }));
  return true;
}

/** Puts the words of a comment that was not posted back where they were written. */
export function rewrite(task: number, to: Destination, words: string): void {
  const { details, drafts } = useFactory.getState();
  // A pull request under review has a box of its own.
  const place = details.get(task)?.review ? `review:${task}` : boxPlace(task);
  const had = drafts[place]?.trim();
  setDraft(place, had ? `${words}\n\n${had}` : words);
  setActivity(task, { to });
  focusBox(task);
}

export const showEnd = (task: number) =>
  useActivity.setState((s) => ({ sent: { task, turn: (s.sent?.turn ?? 0) + 1 } }));

/** Where the box writes to for a comment of the person's own. */
export const sourceOf = ({ source }: TaskComment): Destination => (source === "teamReview" ? "team" : source);

/** Where a task can be written about, the team first. */
export function destinationsOf(detail: TaskDetail): Destination[] {
  const outside = (["jira", "pullRequest"] as const).filter((source) => refOf(detail, source) !== null);
  return ["team", ...outside];
}

// ------------------------------------------------------------------------------------- read until

const place = (project: string, task: number) => `openidea.factory.activity.seen:${project}:${task}`;

/** When the person last had this activity in front of them; `null` the first time. */
export function seenAt(project: string, task: number): number | null {
  try {
    const at = Number(localStorage.getItem(place(project, task)));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function markSeen(project: string, task: number, ms: number): void {
  try {
    localStorage.setItem(place(project, task), String(ms));
  } catch {
    // Without storage nothing is marked as new.
  }
}
