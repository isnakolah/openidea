/** What Follow mode reads from a task's conversation: the files its tools read and edit. Pure. */
import type { AgentEntry, AgentTask } from "@/bindings";
import { ipcPath } from "@/platform/paths";
import { isBusy } from "../model";
import type { EditText } from "./ranges";

export type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

/** An external change to a file counts as the agent's this long after its edit tool ended. */
export const EDIT_GRACE_MS = 3_000;

const EDIT_KINDS = new Set(["edit", "delete", "move"]);

export const isEditTool = (e: ToolEntry) => EDIT_KINDS.has(e.kind);
export const isReadTool = (e: ToolEntry) => e.kind === "read";
export const toolRunning = (e: ToolEntry) => e.status === "pending" || e.status === "running";

/** Every file the tool names, first the one it focuses on. */
export function toolPaths(e: ToolEntry): string[] {
  const out = new Set<string>();
  if (e.focus?.path) out.add(ipcPath(e.focus.path));
  for (const p of e.locations) out.add(ipcPath(p));
  for (const d of e.diffs) out.add(ipcPath(d.path));
  return [...out];
}

/** Where the tool looks: its focus, or its first file. */
export function toolTarget(e: ToolEntry): { path: string; line: number | null } | null {
  if (e.focus?.path) return { path: ipcPath(e.focus.path), line: e.focus.line ?? null };
  const path = toolPaths(e)[0];
  return path ? { path, line: null } : null;
}

/** Claude Code titles a ranged read "Read file.ts (16 - 35)" (1-based). */
const READ_RANGE = /\((\d+)\s*[-–]\s*(\d+)\)\s*$/;

/** The 0-based lines a read tool read: from its focus line, to the end of the range its title names. */
export function readLines(e: ToolEntry): { line: number; endLine: number } | null {
  const line = e.focus?.line;
  const m = READ_RANGE.exec(e.title);
  if (m) {
    const from = Number(m[1]) - 1;
    const to = Number(m[2]) - 1;
    if (to >= from && from >= 0) return { line: line ?? from, endLine: Math.max(to, line ?? from) };
  }
  return line == null ? null : { line, endLine: line };
}

export interface EditTarget {
  task: string;
  running: boolean;
  /** When the edit ended (ms since the epoch); 0 while it runs. */
  endedAt: number;
}

/**
 * The files the tasks' edit tools are writing (or wrote lately), by path. A running tool
 * wins over a finished one, a later finish over an earlier one.
 */
export function editTargets(
  tasks: readonly { id: string; entries: readonly AgentEntry[] }[],
  observedEnd: (task: string, tool: string) => number | undefined = () => undefined,
): Map<string, EditTarget> {
  const out = new Map<string, EditTarget>();
  for (const { id, entries } of tasks) {
    for (const e of entries) {
      if (e.type !== "tool" || !isEditTool(e) || e.status === "failed") continue;
      const running = toolRunning(e);
      const endedAt = running ? 0 : (e.endedMs ?? observedEnd(id, e.id) ?? 0);
      for (const path of toolPaths(e)) {
        const have = out.get(path);
        if (!have || (running && !have.running) || (!have.running && !running && endedAt >= have.endedAt))
          out.set(path, { task: id, running, endedAt });
      }
    }
  }
  return out;
}

/** The task an external change to `path` at `now` comes from, if an agent is (or was just) editing it. */
export function attributeChange(
  path: string,
  targets: ReadonlyMap<string, EditTarget>,
  now: number,
  graceMs = EDIT_GRACE_MS,
): string | null {
  const t = targets.get(path);
  if (!t) return null;
  return t.running || (t.endedAt > 0 && now - t.endedAt <= graceMs) ? t.task : null;
}

export type ToolEvent = { kind: "read" | "edit"; task: string; entry: ToolEntry };

/**
 * Read and edit calls of `entries` not in `known` that name a file, in order; their ids are
 * added to `known`. A call is reported once, as soon as it names a file.
 */
export function newToolEvents(task: string, entries: readonly AgentEntry[], known: Set<string>): ToolEvent[] {
  const out: ToolEvent[] = [];
  for (const e of entries) {
    if (e.type !== "tool" || known.has(e.id)) continue;
    const kind = isEditTool(e) ? "edit" : isReadTool(e) ? "read" : null;
    if (!kind) {
      known.add(e.id);
      continue;
    }
    if (e.status === "failed") {
      known.add(e.id);
      continue;
    }
    if (!toolTarget(e)) continue;
    known.add(e.id);
    out.push({ kind, task, entry: e });
  }
  return out;
}

/** Marks the calls already in `entries` as known (following starts now, not from history), except running ones. */
export function knownTools(entries: readonly AgentEntry[]): Set<string> {
  const known = new Set<string>();
  for (const e of entries) if (e.type === "tool" && !(toolRunning(e) && toolTarget(e))) known.add(e.id);
  return known;
}

/** The latest file the task changed in this turn: what Follow shows (reads open nothing). */
export function lastEditLocation(entries: readonly AgentEntry[]): { path: string; line: number | null } | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type === "user") return null;
    if (e.type === "tool" && isEditTool(e) && e.status !== "failed") {
      const t = toolTarget(e);
      if (t) return t;
    }
  }
  return null;
}

/** A tool that removes its file: once it ran there is nothing left to show. */
export const removesFile = (e: ToolEntry) => e.kind === "delete";

/** The texts an edit tool replaced and wrote in `path`, as its diffs carry them. */
export function editTexts(e: ToolEntry, path: string): EditText[] {
  return e.diffs
    .filter((d) => ipcPath(d.path) === path && d.newText != null)
    .map((d) => ({ oldText: d.oldText ?? "", newText: d.newText! }));
}

/**
 * The task Follow mode follows: the docked one; otherwise the one followed so far while it
 * still runs or shows its result, else the most recently active running one. Only tasks working
 * in the checkout the window shows count (`root`): the others go on in the background. The one a
 * Live view shows (`inPlace`) is followed there, wherever it works; a factory's work only there.
 */
export function pickFollowedTask(
  tasks: Iterable<AgentTask>,
  docked: string | null,
  current: string | null,
  root: string | null = null,
  inPlace: string | null = null,
): string | null {
  const known = [...tasks];
  if (inPlace !== null && known.some((t) => t.id === inPlace)) return inPlace;
  const all = known.filter((t) => t.status !== "archived" && !t.factory && (root === null || worksIn(t, root)));
  if (docked && all.some((t) => t.id === docked)) return docked;
  const busy = all.filter((t) => isBusy(t.status));
  if (current && busy.some((t) => t.id === current)) return current;
  const newest = busy.sort((a, b) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0))[0];
  if (newest) return newest.id;
  return current && all.some((t) => t.id === current) ? current : null;
}

/** Whether `task` works in the checkout at `root` (in it or a folder of it). */
export function worksIn(task: Pick<AgentTask, "cwd">, root: string): boolean {
  const trim = (p: string) => p.replace(/[\\/]+$/, "");
  const cwd = trim(task.cwd ?? "");
  const at = trim(root);
  return cwd === at || cwd.startsWith(`${at}/`) || cwd.startsWith(`${at}\\`);
}

/** The colour token of an agent's caret, strip and marks: Claude Code orange, others neutral. */
export function agentColor(provider: string): string {
  return provider.startsWith("claude") ? "var(--agent-claude)" : "var(--agent-default)";
}

/** `name` of a path, for the bar. */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
