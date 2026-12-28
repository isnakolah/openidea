/**
 * Follow mode state of this window, and what the editor contribution reads to mark the
 * agents' changes: who is editing which file, read bands, and the marks of each file
 * (kept per path, so they survive closing and reopening its tab).
 */
import type { Text } from "@codemirror/state";
import { create } from "zustand";
import { AWAY, isFollowing, type FollowState } from "./followState";
import type { EditTarget } from "./model";
import type { AgentMark } from "./ranges";
import type { Step } from "./steps";

export interface TaskStyle {
  /** The agent's name ("Claude Code"). */
  label: string;
  /** Colour token, `var(--agent-…)`. */
  color: string;
  /** The agent's logo. */
  icon: string;
}

/** Lines the agent just read, banded until `until`. */
export interface ReadBand {
  task: string;
  fromLine: number;
  toLine: number;
  until: number;
}

/** How the steps turn: once each had time to be read, only by the user, or with the agent as it works. */
export type FollowPace = "read" | "manual" | "live";

const PACE_KEY = "openidea.agents.follow.pace";

function storedPace(): FollowPace {
  try {
    const pace = localStorage.getItem(PACE_KEY);
    return pace === "manual" || pace === "live" ? pace : "read";
  } catch {
    return "read";
  }
}

export function setFollowPace(pace: FollowPace) {
  try {
    localStorage.setItem(PACE_KEY, pace);
  } catch {
    // Not kept: the choice lasts this session.
  }
  useFollow.setState({ pace, held: false });
}

/** The reading time of the step shown, running down since `since`; null while it stands still. */
export interface Reading {
  id: string;
  total: number;
  left: number;
  since: number | null;
}

export const readingLeft = (r: Reading, now = Date.now()) =>
  Math.max(0, r.left - (r.since === null ? 0 : now - r.since));

interface FollowStore {
  /** Follow is switched on. Only the user does that, and it is off again after a restart. */
  on: boolean;
  follow: FollowState;
  /** The task followed. */
  task: string | null;
  /** The task the user chose to follow (`agents.followSession`), over the docked one until they dock another. */
  picked: string | null;
  /**
   * The session a Live view on screen shows. It is the one followed, whatever checkout it works in,
   * and its steps turn in that view: nothing else in the window opens or moves for them.
   */
  inPlace: string | null;
  /** The followed task works now: input pauses following only then. */
  active: boolean;
  /** The steps of the followed task, oldest first. */
  steps: readonly Step[];
  /** The step shown (its id), or the one the user left when they looked away. */
  at: string | null;
  /** The furthest step shown: those after it are unread. */
  furthest: string | null;
  /** The user reads the step at leisure (scrolled, selected, pressed Hold): it stays. */
  held: boolean;
  pace: FollowPace;
  reading: Reading | null;
  /** The step line shows: from the first step of a turn until the user closes it or moves on after the last. */
  open: boolean;
  /** What the user opened instead of the step. */
  opened: string | null;
  /** Files agent edit tools write (or wrote lately), by path. */
  targets: Map<string, EditTarget>;
  bands: Map<string, ReadBand>;
  styles: Map<string, TaskStyle>;
  /** Archived tasks: their marks are gone. */
  cleared: ReadonlySet<string>;
  /** The file whose latest change shows the followed agent's caret between its writes, while following. */
  caretPath: string | null;
  /** Where an editor draws the followed agent's caret: the 0-based line, for the bar. */
  caretLine: { path: string; task: string; line: number } | null;
}

export const useFollow = create<FollowStore>(() => ({
  on: false,
  follow: AWAY,
  task: null,
  picked: null,
  inPlace: null,
  active: false,
  steps: [],
  at: null,
  furthest: null,
  held: false,
  pace: storedPace(),
  reading: null,
  open: false,
  opened: null,
  targets: new Map(),
  bands: new Map(),
  styles: new Map(),
  cleared: new Set(),
  caretPath: null,
  caretLine: null,
}));

/** Whether the followed session's steps turn in its Live view. */
export const isInPlace = (s: Pick<FollowStore, "inPlace" | "task"> = useFollow.getState()) =>
  s.inPlace !== null && s.inPlace === s.task;

/**
 * Whether the steps turn by themselves: the switch is on, or they turn in a Live view. Without
 * it a step shows only when the user asks for that one.
 */
export const goesAlong = (s: Pick<FollowStore, "on" | "inPlace" | "task"> = useFollow.getState()) =>
  s.on || isInPlace(s);

/** The switch, off: the page the user is on stays. A Live view on screen keeps its steps. */
export function switchOff() {
  const s = useFollow.getState();
  if (isInPlace(s)) useFollow.setState({ on: false });
  else useFollow.setState({ on: false, follow: AWAY, held: false, reading: null, open: false, opened: null });
}

/** The Live views on screen, the one shown last at the end. */
let places: { session: string }[] = [];
let settling = false;

function settlePlaces() {
  settling = false;
  const inPlace = places.at(-1)?.session ?? null;
  if (useFollow.getState().inPlace !== inPlace) useFollow.setState({ inPlace });
}

export interface HeldPlace {
  /** Its session is the one followed, over the other Live views on screen. */
  raise(): void;
  /** The view is gone or hidden: the one shown before it is followed again, or none. */
  leave(): void;
}

/** A Live view of `session` is on screen: the session is followed in it. */
export function holdPlace(session: string): HeldPlace {
  const own = { session };
  places.push(own);
  settlePlaces();
  return {
    raise() {
      if (!places.includes(own) || places.at(-1) === own) return;
      places = [...places.filter((p) => p !== own), own];
      settlePlaces();
    },
    leave() {
      places = places.filter((p) => p !== own);
      // One view often takes the place of another: what is followed goes straight to that one.
      if (settling) return;
      settling = true;
      queueMicrotask(settlePlaces);
    },
  };
}

/** The user scrolled, selected or clicked in the step shown: it stays until they go on. */
export function holdStep() {
  const s = useFollow.getState();
  if (s.open && !s.held && s.at !== null && isFollowing(s.follow) && s.pace !== "manual")
    useFollow.setState({ held: true });
}

/** The user opened something else (`what`): their place among the steps is kept. */
export function lookAway(what: string | null) {
  const s = useFollow.getState();
  if (!s.open) return;
  // One step was looked at, without following.
  if (!goesAlong(s)) return useFollow.setState({ follow: AWAY, held: false, open: false, opened: null });
  // Everything was read and the agent is done: they simply moved on.
  if (!s.active && s.at === (s.steps.at(-1)?.id ?? null)) return useFollow.setState({ open: false });
  useFollow.setState({ follow: AWAY, opened: what });
}

/** Whether the step shown is the newest. */
export const atLatest = (s: Pick<FollowStore, "steps" | "at"> = useFollow.getState()) =>
  s.steps.length === 0 || s.at === s.steps.at(-1)!.id;

export const taskStyle = (task: string): TaskStyle =>
  useFollow.getState().styles.get(task) ?? { label: task, color: "var(--agent-default)", icon: "toolwindow-agents" };

/** An editor of `path` draws the caret of `task` on `line` (0-based), or none (`line` null). */
export function setCaretLine(path: string, task: string | null, line: number | null) {
  const have = useFollow.getState().caretLine;
  if (task === null || line === null) {
    if (have?.path === path) useFollow.setState({ caretLine: null });
  } else if (have?.path !== path || have.task !== task || have.line !== line)
    useFollow.setState({ caretLine: { path, task, line } });
}

/** The task whose running edit tool writes `path`. */
export function editingTask(path: string): string | null {
  const t = useFollow.getState().targets.get(path);
  return t?.running ? t.task : null;
}

export function showReadBand(path: string, band: ReadBand, now = Date.now()) {
  useFollow.setState((s) => {
    const bands = new Map([...s.bands].filter(([, b]) => b.until > now));
    return { bands: bands.set(path, band) };
  });
}

const saved = new Map<string, { doc: Text; marks: readonly AgentMark[] }>();

/** The marks of `path` with the text they were placed on, saved when its editor changed them. */
export const savedMarks = (path: string) => saved.get(path);

export function saveMarks(path: string, doc: Text, marks: readonly AgentMark[]) {
  if (marks.length) saved.set(path, { doc, marks });
  else saved.delete(path);
}

export function clearTasks(tasks: Iterable<string>) {
  const ids = new Set(tasks);
  if (!ids.size) return;
  for (const [path, v] of saved) {
    const marks = v.marks.filter((m) => !ids.has(m.task));
    if (marks.length !== v.marks.length) saveMarks(path, v.doc, marks);
  }
  useFollow.setState((s) => ({ cleared: new Set([...s.cleared, ...ids]) }));
}

/** Tests and project switches. */
export function resetFollow() {
  saved.clear();
  places = [];
  useFollow.setState({
    on: false,
    follow: AWAY,
    task: null,
    picked: null,
    inPlace: null,
    active: false,
    steps: [],
    at: null,
    furthest: null,
    held: false,
    reading: null,
    open: false,
    opened: null,
    targets: new Map(),
    bands: new Map(),
    styles: new Map(),
    cleared: new Set(),
    caretPath: null,
    caretLine: null,
  });
}
