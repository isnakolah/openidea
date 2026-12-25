/** What the person set in the activity of a page: what it shows, in which order, and where the box writes to. */
import { create } from "zustand";
import type { TalkPlace, TaskComment, TaskDetail } from "@/platform/ipc";
import { refOf } from "../shared/comments";
import { keepByProject, setDraft, useFactory } from "../store";
import type { HistoryKind } from "./historyLines";
import { cardOf, type PageOf } from "./pageOf";

/** Where the box writes to. */
export type Destination = "team" | "jira" | "pullRequest";

export type ActivityTab = "all" | "comments" | "team" | "history";

/** What the next message is about: `source` is where it was written, `null` for something of the team's. */
export interface Attached {
  place: TalkPlace;
  of: string;
  who: string;
  text: string;
  source: Destination | null;
}

/** The number of the card, or the key of a ticket without one. */
export type PageKey = number | string;

interface PageActivity {
  tab: ActivityTab;
  /** Only what these did, by name; empty for everybody. */
  who: ReadonlySet<string>;
  /** Only these kinds of event, in History; empty for all. */
  kinds: ReadonlySet<HistoryKind>;
  oldestFirst: boolean;
  /** The beginning is unfolded. */
  whole: boolean;
  to: Destination;
  /** The person's words before Claude improved them. */
  own: string | null;
  attached: Attached | null;
}

const NONE: ReadonlySet<never> = new Set();
/** Everything is shown. */
export const UNFILTERED = { who: NONE, kinds: NONE } as const;

const FRESH: PageActivity = {
  tab: "all",
  ...UNFILTERED,
  oldestFirst: false,
  whole: false,
  to: "team",
  own: null,
  attached: null,
};

interface ActivityState {
  tasks: Readonly<Record<PageKey, PageActivity>>;
  /** The box of a page that the keyboard goes to; `turn` makes asking twice count. */
  focus: { task: PageKey; turn: number } | null;
  /** The activity of a page comes into view, at one of its questions if it names one. */
  look: { task: PageKey; question: string | null; turn: number } | null;
}

export const useActivity = create<ActivityState>(() => ({
  tasks: {},
  focus: null,
  look: null,
}));
keepByProject(
  () => useActivity.getState().tasks,
  (tasks) => useActivity.setState({ tasks: tasks ?? {}, focus: null, look: null }),
);

export const activityOf = (task: PageKey) => useActivity.getState().tasks[task] ?? FRESH;
export const useActivityOf = (task: PageKey) => useActivity((s) => s.tasks[task] ?? FRESH);
export const setActivity = (task: PageKey, change: Partial<PageActivity>) =>
  useActivity.setState((s) => ({ tasks: { ...s.tasks, [task]: { ...(s.tasks[task] ?? FRESH), ...change } } }));

let turns = 0;
const look = (task: PageKey, question: string | null) =>
  useActivity.setState({ look: { task, question, turn: ++turns } });

/** Opens a tab of the activity and brings it into view. */
export function showTab(task: PageKey, tab: ActivityTab): void {
  setActivity(task, { tab, ...UNFILTERED });
  look(task, null);
}

/** Brings a question into view with the keyboard on its first answer. */
export function showQuestion(task: number, decision: string): void {
  setActivity(task, { tab: "all", ...UNFILTERED, oldestFirst: false });
  look(task, decision);
}

/** What the next message of the page's box is about; the box writes to where that was written. */
export function attach(task: PageKey, what: Attached | null): void {
  setActivity(task, { attached: what, ...(what && { to: what.source ?? "team" }) });
  if (what) focusBox(task);
}

/** Boxes on screen, by task: without one the words go through the conversation in the side window. */
const boxes = new Map<PageKey, number>();

export function boxMounted(task: PageKey): () => void {
  boxes.set(task, (boxes.get(task) ?? 0) + 1);
  return () => {
    const left = (boxes.get(task) ?? 1) - 1;
    if (left) boxes.set(task, left);
    else boxes.delete(task);
  };
}

/** Where the unsent words of a task's box are kept. */
export const boxPlace = (task: PageKey) => `activity:${task}`;

/**
 * Puts `words` in the task's box for the team, after what is written there, and the keyboard
 * behind them. A box that is not on screen takes the keyboard when it is drawn.
 */
export function writeInBox(task: PageKey, words: string): void {
  const place = boxPlace(task);
  const had = useFactory.getState().drafts[place] ?? "";
  if (!had.includes(words.trim())) setDraft(place, had.trim() ? `${had.trimEnd()}\n${words}` : words);
  setActivity(task, { to: "team" });
  useActivity.setState((s) => ({ focus: { task, turn: (s.focus?.turn ?? 0) + 1 } }));
}

/** Puts the keyboard in the task's box; false when none is on screen. */
export function focusBox(task: PageKey): boolean {
  if (!boxes.has(task)) return false;
  useActivity.setState((s) => ({ focus: { task, turn: (s.focus?.turn ?? 0) + 1 } }));
  return true;
}

/** The box writes to Jira, with the keyboard in it. */
export function writeToJira(task: PageKey): void {
  setActivity(task, { to: "jira" });
  focusBox(task);
}

/** Puts the words of a comment that was not posted, or was taken back, where they were written, with what they answered. */
export function rewrite(task: PageKey, to: Destination, words: string, attached?: Attached | null): void {
  const { details, drafts } = useFactory.getState();
  // A pull request under review has a box of its own.
  const place = typeof task === "number" && details.get(task)?.review ? `review:${task}` : boxPlace(task);
  const had = drafts[place]?.trim();
  setDraft(place, had ? `${words}\n\n${had}` : words);
  setActivity(task, { to, ...(attached && { attached }) });
  focusBox(task);
}

/** Where the box writes to for a comment of the person's own. */
export const sourceOf = ({ source }: TaskComment): Destination => (source === "teamReview" ? "team" : source);

/** Where a task can be written about, the team first. */
export function destinationsOf(detail: TaskDetail): Destination[] {
  const outside = (["jira", "pullRequest"] as const).filter((source) => refOf(detail, source) !== null);
  return ["team", ...outside];
}

/** Where can be written from this page, the team first. A ticket the team does not have is written on in Jira only. */
export function placesOf(page: PageOf, detail: TaskDetail | undefined): Destination[] {
  const card = cardOf(page);
  if (!card || card.mirror?.kind === "following") return ["jira"];
  return detail ? destinationsOf(detail) : ["team", "jira"];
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
