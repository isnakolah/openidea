/**
 * The trail: a session's conversation as one row per call, each IDE tool call naming the window
 * it shows its work in (its descriptor's surface), the agent's own tools quiet and without one.
 * Pure: the component renders these rows and jumps to their targets.
 */
import type { AgentEntry } from "@/bindings";
import { ipcPath } from "@/platform/paths";

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;
type SubagentEntry = Extract<AgentEntry, { type: "subagent" }>;

export type TrailRow =
  /** A message of the user's: where a turn starts. */
  | { type: "turn"; key: string; text: string }
  /** Where a phase of the work starts: Understand, Implement, Dev QA, Commit. */
  | { type: "phase"; key: string; phase: Phase }
  /** What the agent said between calls: one line when a phase starts or a finding changes the plan. */
  | { type: "say"; key: string; text: string }
  | { type: "call"; key: string; entry: ToolEntry }
  | { type: "subagent"; key: string; entry: SubagentEntry };

/** The phases of the work, in the order a task usually goes through them. */
export type Phase = "understand" | "implement" | "devQa" | "commit";

/** The phases' names (text catalog keys). */
export const PHASE_LABEL: Record<Phase, string> = {
  understand: "Understand",
  implement: "Implement",
  devQa: "Dev QA",
  commit: "Commit",
};

/** The windows where the agent builds, runs and tests: anything it does there is Dev QA. */
const QA_SURFACES = new Set(["build", "run", "terminal", "debug", "http", "browser", "game"]);

/**
 * The phase a call belongs to, worked out from the tool (not from what the agent says):
 * reads and searches are Understand; edits, moves and deletes are Implement; builds, runs, tests
 * and terminal commands (and reading their results) are Dev QA; preparing a commit or a push is
 * Commit. Null for a call that belongs to no phase (a branch switch, a preview, the to-do list),
 * which stays in the group it comes in.
 */
export function callPhase(e: Pick<ToolEntry, "kind" | "surface" | "title">): Phase | null {
  const surface = e.surface ?? null;
  if (surface === "commit") return "commit";
  // prepare_push shows its work in the Push dialog (surface git), like branch switches, which have no phase.
  if (surface === "git" && e.kind === "other" && e.title.startsWith("Prepare push")) return "commit";
  if (e.kind === "edit" || e.kind === "move" || e.kind === "delete") return "implement";
  if (e.kind === "execute" || (surface && QA_SURFACES.has(surface))) return "devQa";
  if (surface === "preview") return null;
  if (e.kind === "read" || e.kind === "search" || e.kind === "fetch" || e.kind === "think") return "understand";
  return null;
}

/**
 * Whether a call of `phase` opens a new group after `current` (the turn's open group, if any).
 * Understand only opens a turn: a read in the middle of implementing or testing is part of that
 * work. Any other phase opens a group when it differs from the open one, so an edit after a test
 * starts a new Implement group.
 */
export function opensGroup(phase: Phase | null, current: Phase | null): boolean {
  if (!phase) return false;
  if (phase === "understand") return current === null;
  return phase !== current;
}

/** The IDE windows a call can show its work in, with their names (text catalog keys). */
const SURFACES: Record<string, string> = {
  editor: "Editor",
  build: "Build",
  run: "Run",
  commit: "Commit",
  debug: "Debug",
  find: "Find",
  problems: "Problems",
  project: "Project",
  git: "Git",
  http: "HTTP",
  database: "Database",
  preview: "Preview",
  terminal: "Terminal",
  browser: "Browser",
};

/** The window chip of a call: its surface's name, none for the agent's own tools. */
export function surfaceLabel(surface: string | null | undefined): string | null {
  return surface ? (SURFACES[surface] ?? null) : null;
}

/** An IDE tool's call (it has a surface), not one of the agent's own tools. */
export const isIdeCall = (e: ToolEntry) => !!e.surface;

/**
 * One row per call, with the user's messages between turns and what the agent said between
 * calls, grouped by phase: a phase's heading goes before the call that opens it, or before what
 * the agent said just before that call. Each turn starts its groups afresh.
 */
export function trailRows(entries: readonly AgentEntry[]): TrailRow[] {
  const out: TrailRow[] = [];
  let current: Phase | null = null;
  // Where the agent's words since the last call start: a new phase's heading goes there.
  let saidFrom: number | null = null;
  const enter = (phase: Phase | null, key: string) => {
    if (!opensGroup(phase, current)) return;
    out.splice(saidFrom ?? out.length, 0, { type: "phase", key: `p${key}`, phase: phase! });
    current = phase;
  };
  entries.forEach((e, i) => {
    if (e.type === "user") {
      out.push({ type: "turn", key: `u${i}`, text: firstLine(e.text) });
      current = null;
      saidFrom = null;
    } else if (e.type === "agent") {
      const text = e.text.trim();
      if (!text) return;
      saidFrom ??= out.length;
      out.push({ type: "say", key: `a${i}`, text });
    } else if (e.type === "tool") {
      enter(callPhase(e), e.id);
      out.push({ type: "call", key: e.id, entry: e });
      saidFrom = null;
    } else if (e.type === "subagent") {
      enter("understand", `s${e.id}`);
      out.push({ type: "subagent", key: `s${e.id}`, entry: e });
      saidFrom = null;
    }
  });
  return out;
}

const firstLine = (text: string) =>
  text
    .split("\n")
    .find((l) => l.trim())
    ?.trim() ?? "";

/** What the row says at its end: running, failed, or what an edit changed. */
export function callResult(e: ToolEntry): { text: string; tone: "running" | "failed" | "quiet" } {
  if (e.status === "pending" || e.status === "running") return { text: "running", tone: "running" };
  if (e.status === "failed") return { text: "failed", tone: "failed" };
  if (!e.diffs.length) return { text: "", tone: "quiet" };
  const added = e.diffs.reduce((n, d) => n + d.added, 0);
  const removed = e.diffs.reduce((n, d) => n + d.removed, 0);
  return { text: `+${added} −${removed}`, tone: "quiet" };
}

/** Where a row jumps to: the file it is about, the tool window it ran in, or an action. */
export type TrailTarget =
  | { kind: "file"; path: string; line: number | null }
  | { kind: "toolWindow"; id: string }
  | { kind: "action"; id: string };

const TOOL_WINDOWS: Record<string, string> = {
  run: "run",
  build: "build",
  debug: "debug",
  problems: "problems",
  git: "git",
  find: "find",
  project: "project",
  terminal: "terminal",
};

function fileOf(e: ToolEntry): { path: string; line: number | null } | null {
  if (e.focus?.path) return { path: ipcPath(e.focus.path), line: e.focus.line ?? null };
  const path = e.locations[0] ?? e.diffs[0]?.path;
  return path ? { path: ipcPath(path), line: null } : null;
}

/** The surface a call's row jumps to: its file in the editor, else its window. */
export function trailTarget(e: ToolEntry): TrailTarget | null {
  const file = fileOf(e);
  switch (e.surface) {
    case "commit":
      return { kind: "action", id: "vcs.commit" };
    case "database":
      return { kind: "action", id: "db.showToolWindow" };
    case "browser":
      return { kind: "action", id: "browser.focus" };
    case "game":
      return { kind: "action", id: "game.focus" };
    case "editor":
    case "preview":
    case "http":
      return file ? { kind: "file", ...file } : null;
    case undefined:
    case null:
    case "none":
      return file ? { kind: "file", ...file } : null;
    default: {
      const id = TOOL_WINDOWS[e.surface];
      // A file moved or created there opens; a deleted one is gone, so the Project view shows where it was.
      if (id === "project" && file && e.kind !== "delete") return { kind: "file", ...file };
      return id ? { kind: "toolWindow", id } : file ? { kind: "file", ...file } : null;
    }
  }
}

/** The kind's icon (`ui/icons`). */
export function callIcon(kind: string): string {
  switch (kind) {
    case "read":
      return "file";
    case "edit":
    case "move":
      return "edit";
    case "delete":
      return "trash";
    case "search":
      return "search";
    case "execute":
      return "run";
    case "fetch":
      return "web";
    default:
      return "toolwindow-agents";
  }
}
