/**
 * What a run of the agent's work amounts to. Pure: the conversation renders the rows these
 * describe.
 */
import type { AgentEntry } from "@/bindings";
import { sameCalendarDay, TIME_GAP_MS } from "./conversation";
import { conversationRows, type ConversationRow } from "./session/conversationRows";
import { swarmNotice } from "./swarm";

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

/** Tool calls of a run counted by what they did; edits count the files they changed. */
export interface WorkSummary {
  thoughts: number;
  read: number;
  search: number;
  edited: number;
  run: number;
  fetch: number;
  other: number;
  added: number;
  removed: number;
  subagents: number;
}

export function summarizeWork(entries: Iterable<AgentEntry>): WorkSummary {
  const s: WorkSummary = {
    thoughts: 0,
    read: 0,
    search: 0,
    edited: 0,
    run: 0,
    fetch: 0,
    other: 0,
    added: 0,
    removed: 0,
    subagents: 0,
  };
  const edited = new Set<string>();
  const readFiles = new Set<string>();
  let untargetedReads = 0;
  for (const e of entries) {
    if (e.type === "thought") s.thoughts++;
    else if (e.type === "subagent") s.subagents++;
    else if (e.type === "tool") untargetedReads += countTool(s, e, edited, readFiles);
  }
  s.edited = edited.size;
  s.read = readFiles.size + untargetedReads;
  return s;
}

function countTool(s: WorkSummary, e: ToolEntry, edited: Set<string>, readFiles: Set<string>): number {
  for (const d of e.diffs) {
    edited.add(d.path);
    s.added += d.added;
    s.removed += d.removed;
  }
  switch (e.kind) {
    case "read":
      if (e.locations.length > 0) {
        e.locations.forEach((l) => readFiles.add(l));
        return 0;
      }
      return 1;
    case "search":
      s.search++;
      break;
    case "execute":
      s.run++;
      break;
    case "fetch":
      s.fetch++;
      break;
    case "edit":
    case "delete":
    case "move":
      if (!e.diffs.length) e.locations.forEach((l) => edited.add(l));
      break;
    case "think":
      break;
    default:
      s.other++;
  }
  return 0;
}

/**
 * The parts of a summary line, most telling first: "Edited 2 files", "Ran 3 commands"… The
 * caller translates each with its count.
 */
export function workParts(s: WorkSummary): Array<{ text: string; count: number }> {
  const parts: Array<[string, string, number]> = [
    ["Edited 1 file", "Edited {count} files", s.edited],
    ["Ran 1 command", "Ran {count} commands", s.run],
    ["Read 1 file", "Read {count} files", s.read],
    ["Searched once", "Searched {count} times", s.search],
    ["Fetched 1 page", "Fetched {count} pages", s.fetch],
    ["1 subagent", "{count} subagents", s.subagents],
    ["1 other tool call", "{count} other tool calls", s.other],
  ];
  return parts.filter(([, , n]) => n > 0).map(([one, many, count]) => ({ text: count === 1 ? one : many, count }));
}

/** A command a tool ran and how it ended, read from its output (Hermes: `$ cmd`, `- **exit_code:** 0`). */
export interface ToolRun {
  command: string | null;
  output: string;
  exitCode: number | null;
}

/** Splits an `execute` tool's text into its command, output and exit code, where it names them. */
export function toolRun(entry: ToolEntry): ToolRun {
  const text = entry.output ?? "";
  const command = /^\$ (.+)$/m.exec(text)?.[1] ?? null;
  const code = /^- \*\*exit_code:\*\* (-?\d+)\s*$/m.exec(text);
  const output = /^- \*\*output:\*\* ?([\s\S]*?)(?=^- \*\*exit_code:\*\*|(?![\s\S]))/m.exec(text)?.[1];
  return {
    command,
    output: (output ?? (command ? text.replace(`$ ${command}`, "") : text)).trim(),
    exitCode: code ? Number(code[1]) : null,
  };
}

/** How long a tool call took, once it ended; `null` while it runs or when its times aren't known. */
export function toolDuration(entry: ToolEntry): number | null {
  const { startedMs, endedMs } = entry;
  return startedMs != null && endedMs != null ? Math.max(0, endedMs - startedMs) : null;
}

export interface TimeRange {
  startMs: number;
  endMs: number | null;
}

/** Earliest start and latest end timestamp across a run of process entries. */
export function runTimeRange(entries: Iterable<AgentEntry>): TimeRange | null {
  let minStart: number | null = null;
  let maxEnd: number | null = null;
  for (const e of entries) {
    if (e.type === "tool") {
      if (e.startedMs != null && (minStart == null || e.startedMs < minStart)) minStart = e.startedMs;
      if (e.endedMs != null && (maxEnd == null || e.endedMs > maxEnd)) maxEnd = e.endedMs;
    } else if (e.type === "thought" && e.startedMs != null) {
      if (minStart == null || e.startedMs < minStart) minStart = e.startedMs;
    }
  }
  if (minStart == null) return maxEnd != null ? { startMs: maxEnd, endMs: maxEnd } : null;
  return { startMs: minStart, endMs: maxEnd != null && maxEnd >= minStart ? maxEnd : null };
}

/** Total elapsed time of a finished run of entries, from earliest start to latest end. */
export function runDuration(entries: Iterable<AgentEntry>): number | null {
  let minStart: number | null = null;
  let maxEnd: number | null = null;
  for (const e of entries) {
    if (e.type === "tool") {
      if (e.startedMs != null && (minStart == null || e.startedMs < minStart)) minStart = e.startedMs;
      if (e.endedMs != null && (maxEnd == null || e.endedMs > maxEnd)) maxEnd = e.endedMs;
    } else if (e.type === "thought" && e.startedMs != null) {
      if (minStart == null || e.startedMs < minStart) minStart = e.startedMs;
    }
  }
  return minStart != null && maxEnd != null && maxEnd >= minStart ? maxEnd - minStart : null;
}

/** Wall-clock timestamp when an entry began (or `null` when untimed / empty agent text). */
export function entryTimestamp(entry: AgentEntry): number | null {
  switch (entry.type) {
    case "user":
      return entry.sentMs ?? null;
    case "agent":
      return entry.text.trim() ? (entry.sentMs ?? null) : null;
    case "thought":
      return entry.startedMs ?? null;
    case "tool":
      return entry.startedMs ?? entry.endedMs ?? null;
    case "subagent":
      return entry.startedMs;
    default:
      return null;
  }
}

/** Wall-clock timestamp when a conversation row began. */
export function rowTimestamp(row: ConversationRow): number | null {
  return row.kind === "process"
    ? (runTimeRange(row.entries.map(({ entry }) => entry))?.startMs ?? null)
    : entryTimestamp(row.entry);
}

/** A user/recovery row that renders its own inline timestamp and anchors subsequent mid-turn gaps. */
function isUserTimeAnchor(entry: AgentEntry): entry is Extract<AgentEntry, { type: "user" }> {
  return entry.type === "user" && (entry.recovery != null || swarmNotice(entry.text) === null);
}

export interface TimeDivider {
  atMs: number;
  prevMs: number;
}

/**
 * Mid-turn time-gap and day-crossing dividers keyed by `row.index`.
 * Seeds from the start of the turn above `rows[0]` using the same row grouping so prepending
 * earlier history never shifts existing dividers.
 */
export function computeTimeDividers(
  entries: readonly AgentEntry[],
  rows: readonly ConversationRow[],
  grouped = true,
  initialAnchorMs: number | null = null,
): Map<number, TimeDivider> {
  const out = new Map<number, TimeDivider>();
  if (!rows.length) return out;
  const firstIndex = rows[0]!.index;
  let lastAnchorMs: number | null = initialAnchorMs;
  const step = (row: ConversationRow, record: boolean) => {
    if (row.kind === "entry" && isUserTimeAnchor(row.entry)) {
      if (row.entry.sentMs != null) lastAnchorMs = row.entry.sentMs;
      return;
    }
    const ts = rowTimestamp(row);
    if (ts == null) return;
    if (lastAnchorMs == null) {
      lastAnchorMs = ts;
      return;
    }
    if (ts > lastAnchorMs && (ts - lastAnchorMs >= TIME_GAP_MS || !sameCalendarDay(lastAnchorMs, ts))) {
      if (record) out.set(row.index, { atMs: ts, prevMs: lastAnchorMs });
      lastAnchorMs = ts;
    }
  };
  if (firstIndex > 0) {
    let seedFrom = 0;
    for (let i = firstIndex - 1; i >= 0; i--) {
      const e = entries[i]!;
      if (isUserTimeAnchor(e) && e.sentMs != null) {
        seedFrom = i;
        break;
      }
    }
    for (const row of conversationRows(entries.slice(0, firstIndex), seedFrom, grouped)) {
      step(row, false);
    }
  }
  for (const row of rows) step(row, true);
  return out;
}

/** Latest persisted activity timestamp among non-prompt entries after `afterIndex` (`-1` scans all). */
export function lastTurnActivityMs(entries: readonly AgentEntry[], afterIndex = -1): number | null {
  let latest: number | null = null;
  const bump = (ms: number | null | undefined) => {
    if (ms != null && (latest == null || ms > latest)) latest = ms;
  };
  for (let i = Math.max(0, afterIndex + 1); i < entries.length; i++) {
    const e = entries[i]!;
    switch (e.type) {
      case "user":
        if (e.steered) bump(e.sentMs);
        break;
      case "agent":
        bump(e.sentMs);
        break;
      case "thought":
        bump(e.startedMs);
        break;
      case "tool":
        bump(e.startedMs);
        bump(e.endedMs);
        break;
      case "subagent":
        bump(e.startedMs);
        bump(e.endedMs);
        break;
    }
  }
  return latest;
}

/**
 * How long each finished thought took, by index: from its start to the start of what came
 * next that keeps time (a tool call, another thought) or else the end of its turn.
 */
export function thoughtDurations(entries: readonly AgentEntry[]): Map<number, number> {
  const out = new Map<number, number>();
  let open: { index: number; started: number } | null = null;
  let turnEnd: number | null = null;
  // An untimed entry (older history) says nothing about when the open thought ended.
  const close = (at: number | null | undefined) => {
    if (at == null) return;
    if (open) out.set(open.index, Math.max(0, at - open.started));
    open = null;
  };
  entries.forEach((e, i) => {
    if (e.type === "user" && !e.steered) {
      close(turnEnd);
      open = null;
      turnEnd = e.doneMs ?? null;
    } else if (e.type === "tool") close(e.startedMs);
    else if (e.type === "thought" && e.startedMs != null) {
      close(e.startedMs);
      open = { index: i, started: e.startedMs };
    }
  });
  close(turnEnd);
  return out;
}

/** What a command checks, read from its text: tests, or a build/lint/type check. */
export type CheckKind = "test" | "check";

/** Runners whose subcommand says what they do (`cargo test`, `go vet`, `dotnet build`). */
const SUBCOMMAND_TOOLS = new Set(["cargo", "dotnet", "go", "swift", "flutter", "dart", "mix", "zig", "deno"]);
const SUBCOMMAND_KIND: Record<string, CheckKind> = {
  test: "test",
  nextest: "test",
  build: "check",
  check: "check",
  clippy: "check",
  vet: "check",
  lint: "check",
};
/** Package managers that run a project's scripts (`pnpm test`, `npm run build`, `pnpm docs:build`). */
const SCRIPT_TOOLS = new Set(["npm", "pnpm", "yarn", "bun"]);
/** Build tools that run tasks (`gradle test`, `./mvnw verify`, `make check`). */
const TASK_TOOLS = new Set(["gradle", "gradlew", "mvn", "mvnw", "make", "just"]);
const TEST_RUNNERS = new Set(["pytest", "unittest", "vitest", "jest", "mocha", "rspec", "phpunit", "ctest"]);
const CHECKERS = new Set(["tsc", "eslint", "oxlint", "biome", "ruff", "mypy", "golangci-lint"]);
/** Flags of a package manager that take a value: `pnpm -C web test`. */
const VALUE_FLAGS = new Set(["-C", "--dir", "--prefix", "--cwd", "--filter", "-F", "-w", "--workspace"]);
/** Wrappers that run the command after them: `npx vitest`, `uv run pytest`, `python -m pytest`. */
const WRAPPERS = /^(?:(?:npx|bunx|pnpx)\s+|(?:pnpm|yarn)\s+(?:exec|dlx)\s+|(?:uv|poetry)\s+run\s+|python3?\s+-m\s+)/;

const TEST_NAME = /(?:^|[:_-])(?:test|tests|spec|e2e)(?:[:_-]|$)/;
const CHECK_NAME = /(?:^|[:_-])(?:build|lint|typecheck|check|tsc|compile)(?:[:_-]|$)/;
const TASK_TEST_NAME = /(?:^|[:_-])(?:test|tests|check|verify)$/;
const TASK_CHECK_NAME = /(?:^|[:_-])(?:build|compile|lint|assemble|package)$/;

const nameKind = (name: string): CheckKind | null =>
  TEST_NAME.test(name) ? "test" : CHECK_NAME.test(name) ? "check" : null;

function segmentKind(segment: string): CheckKind | null {
  let text = segment.trim().replace(/^(?:\w+=\S*\s+)+/, "");
  for (let unwrapped = text.replace(WRAPPERS, ""); unwrapped !== text; unwrapped = text.replace(WRAPPERS, ""))
    text = unwrapped;
  const words = text.split(/\s+/).filter(Boolean);
  const tool = (words[0] ?? "").replace(/^.*\//, "");
  const args = words.slice(1);
  if (TEST_RUNNERS.has(tool)) return "test";
  if (CHECKERS.has(tool)) return "check";
  if (SUBCOMMAND_TOOLS.has(tool)) return SUBCOMMAND_KIND[args.find((a) => !a.startsWith("-")) ?? ""] ?? null;
  if (SCRIPT_TOOLS.has(tool)) {
    const rest: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (VALUE_FLAGS.has(args[i]!)) i++;
      else if (!args[i]!.startsWith("-")) rest.push(args[i]!);
    }
    const script = rest[0] === "run" ? rest[1] : rest[0];
    if (!script) return null;
    return TEST_RUNNERS.has(script) ? "test" : CHECKERS.has(script) ? "check" : nameKind(script);
  }
  if (TASK_TOOLS.has(tool)) {
    const tasks = args.filter((a) => !a.startsWith("-"));
    if (tasks.some((t) => TASK_TEST_NAME.test(t))) return "test";
    if (tasks.some((t) => TASK_CHECK_NAME.test(t))) return "check";
  }
  return null;
}

/**
 * Whether a shell command runs the project's tests or checks its build: `cargo test`,
 * `pnpm lint`, `./gradlew check`… `null` for anything else. A chain counts as tests when
 * any of its commands runs them.
 */
export function checkKind(command: string): CheckKind | null {
  let kind: CheckKind | null = null;
  for (const segment of command.split(/&&|\|\||;|\|/)) {
    const k = segmentKind(segment);
    if (k === "test") return "test";
    kind ??= k;
  }
  return kind;
}

/** How a file changed in a turn, as the summary card marks it. */
export type FileChange = "added" | "modified" | "deleted";

export interface TurnFile {
  path: string;
  change: FileChange;
  added: number;
  removed: number;
}

export interface TurnCheck {
  command: string;
  kind: CheckKind;
  passed: boolean;
}

/** What the latest turn did, for the card at its end. */
export interface TurnReport {
  /** The turn's prompt index in the conversation. */
  prompt: number;
  /** Changed files, the most changed first. */
  files: TurnFile[];
  added: number;
  removed: number;
  /** Commands the turn ran. */
  commands: number;
  /** The build, lint and test commands it ran, the last run of each. */
  checks: TurnCheck[];
  /** From the prompt to the end of the turn; `null` when not known. */
  tookMs: number | null;
}

/** What a command a tool ran is called: its structured command, else the one its output names, else its title. */
export function toolCommand(entry: ToolEntry): string {
  return entry.command?.trim() || toolRun(entry).command || entry.title || entry.kind;
}

/**
 * What the latest turn (from the last message the user sent, steering included) changed and
 * checked; `null` without a prompt. Failed calls changed nothing.
 */
export function turnReport(entries: readonly AgentEntry[]): TurnReport | null {
  const prompt = entries.findLastIndex((e) => e.type === "user" && !e.steered);
  if (prompt < 0) return null;
  const asked = entries[prompt] as Extract<AgentEntry, { type: "user" }>;
  const files = new Map<string, TurnFile>();
  const file = (path: string, change: FileChange) => {
    let f = files.get(path);
    if (!f) files.set(path, (f = { path, change, added: 0, removed: 0 }));
    return f;
  };
  const checks = new Map<string, TurnCheck>();
  let commands = 0;
  for (const e of entries.slice(prompt + 1)) {
    if (e.type !== "tool") continue;
    if (e.kind === "execute") {
      commands++;
      const command = toolCommand(e);
      const kind = checkKind(command);
      if (kind && e.status !== "pending" && e.status !== "running") {
        const { exitCode } = toolRun(e);
        checks.delete(command);
        checks.set(command, { command, kind, passed: exitCode != null ? exitCode === 0 : e.status === "completed" });
      }
    }
    if (e.status === "failed") continue;
    for (const d of e.diffs) {
      const f = file(d.path, d.oldText === "" && !!d.newText ? "added" : "modified");
      f.added += d.added;
      f.removed += d.removed;
    }
    if (e.kind === "delete") for (const path of e.locations) file(path, "deleted").change = "deleted";
    else if ((e.kind === "edit" || e.kind === "move") && !e.diffs.length)
      for (const path of e.locations) file(path, "modified");
  }
  const list = [...files.values()].sort((a, b) => b.added + b.removed - (a.added + a.removed));
  return {
    prompt,
    files: list,
    added: list.reduce((n, f) => n + f.added, 0),
    removed: list.reduce((n, f) => n + f.removed, 0),
    commands,
    checks: [...checks.values()],
    tookMs: asked.sentMs != null && asked.doneMs != null ? Math.max(0, asked.doneMs - asked.sentMs) : null,
  };
}
