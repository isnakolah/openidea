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
  | { type: "call"; key: string; entry: ToolEntry }
  | { type: "subagent"; key: string; entry: SubagentEntry };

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
};

/** The window chip of a call: its surface's name, none for the agent's own tools. */
export function surfaceLabel(surface: string | null | undefined): string | null {
  return surface ? (SURFACES[surface] ?? null) : null;
}

/** An IDE tool's call (it has a surface), not one of the agent's own tools. */
export const isIdeCall = (e: ToolEntry) => !!e.surface;

/** One row per call, with the user's messages between turns. */
export function trailRows(entries: readonly AgentEntry[]): TrailRow[] {
  const out: TrailRow[] = [];
  entries.forEach((e, i) => {
    if (e.type === "user") {
      const text =
        e.text
          .split("\n")
          .find((l) => l.trim())
          ?.trim() ?? "";
      out.push({ type: "turn", key: `u${i}`, text });
    } else if (e.type === "tool") out.push({ type: "call", key: e.id, entry: e });
    else if (e.type === "subagent") out.push({ type: "subagent", key: `s${e.id}`, entry: e });
  });
  return out;
}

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
