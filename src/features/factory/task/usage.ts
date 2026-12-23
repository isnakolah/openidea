/** The sums behind the Usage view: what used the tokens and the time of one task. */
import type {
  Decision,
  LoadedKind,
  LoadedUse,
  Role,
  SessionUse,
  TaskState,
  TaskUse,
  TokenUse,
  TurnUse,
  UsageRecord,
} from "@/platform/ipc";

/** Tokens added up. `fresh` is what did not come from the cache, what was written included. */
export interface Tokens {
  fresh: number;
  cached: number;
  all: number;
  /** Some were reported. Without, the zeros say nothing: a turn tells its tokens when it ends. */
  known: boolean;
}

export function tokensOf(turns: readonly Pick<TurnUse, "tokens">[]): Tokens {
  let fresh = 0;
  let cached = 0;
  let known = false;
  for (const { tokens } of turns) {
    if (!tokens) continue;
    known = true;
    fresh += tokens.fresh + tokens.output;
    cached += tokens.cached;
  }
  return { fresh, cached, all: fresh + cached, known };
}

const allOf = (t: TokenUse | null) => (t ? t.fresh + t.cached + t.output : 0);
const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** "812", "412k", "1.4M". */
export function short(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** The share of a bar, wide enough to be seen when there is anything. */
export const share = (n: number, of: number) =>
  of > 0 && n > 0 ? `${Math.min(100, Math.max(0.5, (n / of) * 100)).toFixed(1)}%` : "0%";

/** The sessions of one member, or all of them. */
export const inScope = (use: TaskUse, member: string | null): SessionUse[] =>
  member === null ? use.sessions : use.sessions.filter((s) => s.member === member);

/** Every turn in the order the task saw them. */
export const turnsOf = (sessions: readonly SessionUse[]): TurnUse[] =>
  sessions.flatMap((s) => s.turns).sort((a, b) => a.startedMs - b.startedMs);

/** What reported costs add up to; `null` when none was reported. */
export function costOf(turns: readonly TurnUse[]): number | null {
  const known = turns.flatMap((t) => (t.costUsd === null ? [] : [t.costUsd]));
  return known.length > 0 ? add(known) : null;
}

export interface AgentRow {
  member: string;
  role: Role;
  model: string | null;
  turns: number;
  /** One of them runs now. */
  running: boolean;
  tokens: Tokens;
  costUsd: number | null;
}

const runs = (turns: readonly TurnUse[]) => turns.some((t) => t.endedMs === null);

/** By agent, the one that used the most first. A member's sessions count together. */
export function byAgent(use: TaskUse): AgentRow[] {
  const members = [...new Set(use.sessions.map((s) => s.member))];
  return members
    .map((member): AgentRow => {
      const sessions = inScope(use, member);
      const turns = turnsOf(sessions);
      const last = sessions.at(-1)!;
      return {
        member,
        role: last.role,
        model: last.model,
        turns: turns.length,
        running: runs(turns),
        tokens: tokensOf(turns),
        costUsd: costOf(turns),
      };
    })
    .sort((a, b) => b.tokens.all - a.tokens.all);
}

export interface StatusRow {
  state: TaskState;
  /** After the task had been sent back. */
  again: boolean;
  turns: number;
  running: boolean;
  tokens: Tokens;
}

const STATUSES: readonly [TaskState, boolean][] = [
  ["planned", false],
  ["building", false],
  ["testing", false],
  ["building", true],
  ["testing", true],
  ["review", false],
  ["needsYou", false],
  ["done", false],
];

/** By the status the task was in, in the order of the board. */
export const byStatus = (turns: readonly TurnUse[]): StatusRow[] =>
  STATUSES.map(([state, again]) => {
    const here = turns.filter((t) => t.state === state && t.again === again);
    return { state, again, turns: here.length, running: runs(here), tokens: tokensOf(here) };
  }).filter((row) => row.turns > 0);

export interface ToolRow {
  name: string;
  server: string | null;
  calls: number;
  failed: number;
  ms: number;
  /** Estimated from what the calls returned. */
  tokens: number;
}

export function byTool(turns: readonly TurnUse[]): ToolRow[] {
  const rows = new Map<string, ToolRow>();
  for (const { name, server, calls, failed, ms, tokens } of turns.flatMap((t) => t.tools)) {
    const key = `${server ?? ""}\n${name}`;
    const row = rows.get(key) ?? { name, server, calls: 0, failed: 0, ms: 0, tokens: 0 };
    rows.set(key, {
      ...row,
      calls: row.calls + calls,
      failed: row.failed + failed,
      ms: row.ms + ms,
      tokens: row.tokens + tokens,
    });
  }
  return [...rows.values()].sort((a, b) => b.tokens - a.tokens || b.calls - a.calls);
}

/** The first rows, and the others as one: a long tail says nothing row by row. */
export function folded(rows: readonly ToolRow[], most: number): { shown: ToolRow[]; rest: ToolRow[] } {
  // One row more takes the place of the line that would name it.
  if (rows.length <= most + 1) return { shown: [...rows], rest: [] };
  return { shown: rows.slice(0, most), rest: rows.slice(most) };
}

/** The turn that used the most, by its place in `turns`, and the tool it called most. */
export function topTurn(turns: readonly TurnUse[]): { index: number; tool: string | null; calls: number } | null {
  let index = -1;
  turns.forEach((t, i) => {
    if (allOf(t.tokens) > (index < 0 ? 0 : allOf(turns[index]!.tokens))) index = i;
  });
  if (index < 0) return null;
  const most = byTool([turns[index]!]).sort((a, b) => b.calls - a.calls)[0];
  return { index, tool: most?.name ?? null, calls: most?.calls ?? 0 };
}

// ---------------------------------------------------------------------------
// Time

type Span = readonly [from: number, to: number];

/** Overlapping spans as one. */
export function merged(spans: readonly Span[]): Span[] {
  const out: [number, number][] = [];
  for (const [from, to] of spans.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

const lengthOf = (spans: readonly Span[]) => add(spans.map(([a, b]) => b - a));

/** How long `spans` lie outside of `others`; both without overlaps of their own. */
function outside(spans: readonly Span[], others: readonly Span[]): number {
  const common = spans.flatMap(([a, b]) => others.map(([c, d]) => Math.max(0, Math.min(b, d) - Math.max(a, c))));
  return lengthOf(spans) - add(common);
}

export interface TimeSplit {
  openMs: number;
  workingMs: number;
  /** The two parts of working. */
  modelMs: number;
  toolsMs: number;
  personMs: number;
  /** Nobody worked and nothing waited for the person: a place in line. */
  lineMs: number;
}

/** Where the time went, from its start to its end or now. Agents that work side by side count once. */
export function timeSplit(
  use: Pick<TaskUse, "startedMs" | "doneMs">,
  turns: readonly TurnUse[],
  decisions: readonly Pick<Decision, "askedMs" | "answeredMs">[],
  now: number,
): TimeSplit {
  const until = use.doneMs ?? now;
  // The Lead plans it before it starts.
  const from = Math.min(use.startedMs ?? until, ...turns.map((t) => t.startedMs));
  const within = (a: number, b: number): Span => [Math.max(from, a), Math.min(until, b)];
  const busy = merged(turns.map((t) => within(t.startedMs, t.endedMs ?? now)));
  const asked = merged(decisions.map((d) => within(d.askedMs, d.answeredMs ?? now)));
  const took = lengthOf(busy);
  const permission = Math.min(took, add(turns.map((t) => t.waitMs)));
  const [model, tools] = [add(turns.map((t) => t.modelMs)), add(turns.map((t) => t.toolMs))];
  const workingMs = took - permission;
  const toolsMs = model + tools > 0 ? (workingMs * tools) / (model + tools) : 0;
  const openMs = Math.max(0, until - from);
  const personMs = permission + outside(asked, busy);
  return {
    openMs,
    workingMs,
    modelMs: workingMs - toolsMs,
    toolsMs,
    personMs,
    lineMs: Math.max(0, openMs - workingMs - personMs),
  };
}

/** How often task `task` waited in line, and for how long: until it started, or an agent of it did. */
export function waitsOf(
  record: readonly UsageRecord[],
  task: number,
  turns: readonly TurnUse[],
  now: number,
): { times: number; ms: number } {
  const mine = record.filter((r) => r.task === task);
  const starts = [...mine.filter((r) => r.kind === "start").map((r) => r.atMs), ...turns.map((t) => t.startedMs)];
  const waits = mine.filter((r) => r.kind === "wait");
  // The reason can change while it waits: that is still one wait.
  const spans = merged(waits.map((r) => [r.atMs, Math.min(now, ...starts.filter((at) => at >= r.atMs))]));
  return { times: spans.length, ms: lengthOf(spans) };
}

// ---------------------------------------------------------------------------
// What was loaded

export interface LoadedGroup {
  kind: LoadedKind;
  items: LoadedUse[];
  used: number;
  /** What the group adds to every turn, about. */
  tokens: number;
}

const KINDS: readonly LoadedKind[] = ["server", "skill", "memory", "plugin"];

/** What the sessions started with, each thing once; without the servers that are off now. */
export function loadedGroups(sessions: readonly SessionUse[], off: readonly string[] = []): LoadedGroup[] {
  const items = new Map<string, LoadedUse>();
  for (const l of sessions.flatMap((s) => s.loaded)) {
    if (l.kind === "server" && off.includes(l.name)) continue;
    const key = `${l.kind}\n${l.name}`;
    const known = items.get(key);
    items.set(key, known ? { ...l, used: known.used || l.used, tokens: Math.max(known.tokens, l.tokens) } : l);
  }
  return KINDS.map((kind) => {
    const here = [...items.values()].filter((l) => l.kind === kind);
    return { kind, items: here, used: here.filter((l) => l.used).length, tokens: add(here.map((l) => l.tokens)) };
  }).filter((g) => g.items.length > 0);
}

/** MCP servers no agent of the task ever called. The IDE's own carries the board and stays. */
export const idleServers = (groups: readonly LoadedGroup[]): LoadedUse[] =>
  groups.filter((g) => g.kind === "server").flatMap((g) => g.items.filter((l) => !l.used && !l.builtin));

/** The session whose context is shown: the Builder's when there is one, the last that tells. */
export function contextSession(sessions: readonly SessionUse[]): SessionUse | null {
  const telling = sessions.filter((s) => s.context !== null);
  return telling.findLast((s) => s.role === "builder") ?? telling.at(-1) ?? null;
}

// ---------------------------------------------------------------------------
// The trace

export interface TraceTurn {
  key: string;
  session: SessionUse;
  turn: TurnUse;
  /** Its place in the task, from 1, the same as in Per turn. */
  number: number;
  fromMs: number;
  toMs: number;
}

/** The turns on one timeline. */
export function traceOf(
  sessions: readonly SessionUse[],
  now: number,
): { turns: TraceTurn[]; fromMs: number; toMs: number } {
  const turns = sessions
    .flatMap((session) => session.turns.map((turn) => ({ session, turn })))
    .sort((a, b) => a.turn.startedMs - b.turn.startedMs)
    .map(({ session, turn }, i) => ({
      key: `${session.session}:${turn.startedMs}`,
      session,
      turn,
      number: i + 1,
      fromMs: turn.startedMs,
      toMs: Math.max(turn.startedMs, turn.endedMs ?? now),
    }));
  if (turns.length === 0) return { turns, fromMs: now, toMs: now };
  return { turns, fromMs: turns[0]!.fromMs, toMs: Math.max(...turns.map((t) => t.toMs)) };
}
