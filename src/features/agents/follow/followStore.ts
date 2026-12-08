/**
 * Follow mode state of this window, and what the editor contribution reads to mark the
 * agents' changes: who is editing which file, read bands, and the marks of each file
 * (kept per path, so they survive closing and reopening its tab).
 */
import type { Text } from "@codemirror/state";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { FOLLOWING, onInput, onPause, onResume, onToggle, type FollowState } from "./followState";
import type { EditTarget } from "./model";
import type { AgentMark } from "./ranges";

export interface TaskStyle {
  /** The agent's name ("Claude Code"). */
  label: string;
  /** Colour token, `var(--agent-…)`. */
  color: string;
}

/** Lines the agent just read, banded until `until`. */
export interface ReadBand {
  task: string;
  fromLine: number;
  toLine: number;
  until: number;
}

/** How Follow shows an edit: the file in its editor (the default), or a unified diff against the turn's start. */
export type FollowView = "diff" | "editor";

const VIEW_KEY = "openidea.agents.follow.view";

function storedView(): FollowView {
  try {
    return localStorage.getItem(VIEW_KEY) === "diff" ? "diff" : "editor";
  } catch {
    return "editor";
  }
}

export function setFollowView(view: FollowView) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Not kept: the choice lasts this session.
  }
  useFollow.setState({ view });
}

interface FollowStore {
  follow: FollowState;
  view: FollowView;
  /** The task followed. */
  task: string | null;
  /** The followed task works now: input pauses following only then. */
  active: boolean;
  /** The followed task was seen working in this window: once it stops, the bar says Done. */
  worked: boolean;
  /** Files agent edit tools write (or wrote lately), by path. */
  targets: Map<string, EditTarget>;
  bands: Map<string, ReadBand>;
  styles: Map<string, TaskStyle>;
  /** Archived tasks: their marks are gone. */
  cleared: ReadonlySet<string>;
  /** The Done bar dismissed, as `task:updatedMs`. */
  dismissedDone: string | null;
  /** The turn change the user stepped to (its tool call id); null: the latest. */
  changeAt: string | null;
  /** The file whose latest change shows the followed agent's caret between its writes, while following. */
  caretPath: string | null;
  /** Where an editor draws the followed agent's caret: the 0-based line, for the bar. */
  caretLine: { path: string; task: string; line: number } | null;
}

export const useFollow = create<FollowStore>(() => ({
  follow: FOLLOWING,
  view: storedView(),
  task: null,
  active: false,
  worked: false,
  targets: new Map(),
  bands: new Map(),
  styles: new Map(),
  cleared: new Set(),
  dismissedDone: null,
  changeAt: null,
  caretPath: null,
  caretLine: null,
}));

const setFollow = (next: FollowState) => {
  if (next !== useFollow.getState().follow) useFollow.setState({ follow: next });
};

/** The user typed, clicked, scrolled in an editor or a tool window, or opened a file. */
export function noteUserInput(now = Date.now()) {
  const s = useFollow.getState();
  if (s.active || s.follow.mode === "paused") setFollow(onInput(s.follow, now));
}

/** Following again a session that works through the IDE in a worktree another checkout is shown for: the window moves onto it. */
function retargetOnFollow() {
  const { follow, task } = useFollow.getState();
  if (follow.mode === "following" && task) void executeAction("agents.retargetWindow", task);
}

export const pauseFollow = (now = Date.now()) => setFollow(onPause(useFollow.getState().follow, now));
export const resumeFollow = () => {
  setFollow(onResume());
  retargetOnFollow();
};
export const toggleFollow = (now = Date.now()) => {
  setFollow(onToggle(useFollow.getState().follow, now));
  retargetOnFollow();
};

export const taskStyle = (task: string): TaskStyle =>
  useFollow.getState().styles.get(task) ?? { label: task, color: "var(--agent-default)" };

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
  useFollow.setState({
    follow: FOLLOWING,
    task: null,
    active: false,
    worked: false,
    targets: new Map(),
    bands: new Map(),
    styles: new Map(),
    cleared: new Set(),
    dismissedDone: null,
    changeAt: null,
    caretPath: null,
    caretLine: null,
  });
}
