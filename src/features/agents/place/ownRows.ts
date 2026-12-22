/**
 * The project's own sessions as rows of the agents' list: what needs you, what goes on or was
 * worked on today, and what is finished. A model comparison is one row with its attempts under
 * it, a swarm its coordinator's row with the members under it.
 */
import type { AgentEntry, AgentTask, AgentWorkStatus } from "@/bindings";
import { tx } from "@/platform/i18n";
import { formatClock, formatDay } from "@/platform/dateFormat";
import type { AgentRow } from "@/workbench/contributions";
import { attemptDisplayLabel } from "../compareModel";
import {
  branchLabel,
  hasBackgroundTasks,
  isInterrupted,
  isWaitingForNetwork,
  taskDisplayTitle,
  taskStatusLabel,
} from "../model";
import { awaitingOf, type AwaitingSets } from "../sessions/attention";
import { isRemoved, recencyOf, rowKind, type SessionRow } from "../sessions/sessionsModel";
import { membersByCoordinator } from "../useTaskList";
import { pendingRequest } from "../workItems";
import { compareRow, sessionRow } from "./keys";

export interface OwnRowsInput extends AwaitingSets {
  /** The sessions to list, automated runs already filtered. */
  tasks: readonly AgentTask[];
  entries: ReadonlyMap<string, readonly AgentEntry[]>;
  unread: ReadonlySet<string>;
  /** Where each session's work stands, for the ones read from git. */
  status: ReadonlyMap<string, AgentWorkStatus>;
  /** The session shown now: never folded away with the finished ones. */
  current: string | null;
  /** Whether you hold it before its next step. */
  paused: (task: string) => boolean;
  /** Sessions other apps recorded, not imported yet. */
  external: readonly SessionRow[];
  now: number;
}

const MINUTE = 60_000;

/** "12 min": how long it waits for you. */
export function waited(since: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - since) / MINUTE));
  if (minutes < 60) return tx`${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? tx`${hours} h` : formatDay(new Date(since), undefined, true);
}

/** The hour for today, else the day. */
const when = (ms: number, now: number) =>
  !ms
    ? undefined
    : recencyOf(ms, now) === "today"
      ? formatClock(new Date(ms))
      : formatDay(new Date(ms), undefined, true);

const touched = (task: AgentTask) => task.updatedMs ?? task.createdMs ?? 0;

/** Reading a long conversation for an open question is done once for each change of it. */
const asking = new WeakMap<readonly AgentEntry[], boolean>();
function hasRequest(entries: readonly AgentEntry[] | undefined): boolean {
  if (!entries) return false;
  let has = asking.get(entries);
  if (has === undefined) asking.set(entries, (has = pendingRequest(entries) !== null));
  return has;
}

/** How session `task` stands: its group, its mark and what is said after its title. */
function standing(task: AgentTask, input: OwnRowsInput): Pick<AgentRow, "group" | "mark" | "note" | "end"> {
  const at = touched(task);
  const end = when(at, input.now);
  const place =
    task.isolation === "worktree" ? branchLabel(task.branch) || tx("a copy of the project") : tx("your chat");
  if (task.status === "archived") return { group: "finished", mark: "done", note: tx("archived"), end };
  const awaits = awaitingOf(task.id, input);
  if (awaits || task.status === "needsInput" || hasRequest(input.entries.get(task.id)))
    return {
      group: "needs",
      mark: "asks",
      note:
        awaits === "commit" ? tx("asks you to commit") : awaits === "push" ? tx("asks you to push") : tx("asks you"),
      end: at ? waited(at, input.now) : undefined,
    };
  if (isInterrupted(task)) return { group: "needs", mark: "paused", note: tx("interrupted"), end };
  const status = input.status.get(task.id);
  const shown = task.id === input.current;
  if (isRemoved(task, status))
    return { group: shown ? "now" : "finished", mark: "done", note: tx("worktree removed"), end };
  if (isWaitingForNetwork(task)) return { group: "now", mark: "waiting", note: tx(taskStatusLabel(task)), end };
  switch (rowKind(task, status, false)) {
    case "running":
      return { group: "now", mark: input.paused(task.id) ? "paused" : "working", note: place, end };
    case "failed":
      return { group: "now", mark: "failed", note: tx(taskStatusLabel(task)), end };
    default:
      if (hasBackgroundTasks(task)) return { group: "now", mark: "waiting", note: place, end };
      if (input.unread.has(task.id)) return { group: "now", mark: "unread", note: place, end };
      return {
        group: shown || recencyOf(at, input.now) === "today" ? "now" : "finished",
        mark: "done",
        note: place,
        end,
      };
  }
}

/** A row with what its place in the list goes by. */
interface Placed {
  row: AgentRow;
  created: number;
  touched: number;
}

/**
 * What waits longest is first; what goes on keeps its place, so that no row moves as it works.
 * Rows under another keep the order they were given: `agentRows` puts them after their parent.
 */
function inOrder(all: Placed[]): AgentRow[] {
  const nested = (p: Placed) => !!p.row.parent && p.row.group !== "needs";
  const of = (group: AgentRow["group"], by: (a: Placed, b: Placed) => number) =>
    all.filter((p) => p.row.group === group && !nested(p)).sort(by);
  return [
    ...of("needs", (a, b) => a.touched - b.touched),
    ...of("now", (a, b) => b.created - a.created),
    ...of("finished", (a, b) => b.touched - a.touched),
    ...all.filter(nested),
  ].map((p) => p.row);
}

/** One row for a comparison: its attempts say what they do under it. */
function comparison(batch: string, members: readonly AgentTask[], rows: readonly AgentRow[], now: number): Placed {
  const attempts = members.filter((t) => t.batch?.role !== "judge");
  const first = attempts[0] ?? members[0]!;
  const any = (test: (row: AgentRow) => boolean) => rows.some(test);
  const at = Math.max(...members.map(touched));
  return {
    row: {
      key: compareRow(batch),
      group: any((r) => r.group !== "finished") ? "now" : "finished",
      mark: any((r) => r.mark === "working")
        ? "working"
        : any((r) => r.mark === "asks")
          ? "waiting"
          : any((r) => r.mark === "unread")
            ? "unread"
            : rows.every((r) => r.mark === "failed")
              ? "failed"
              : "done",
      title: attempts.length ? first.title : first.title.replace(/^Judge:\s*/, ""),
      note: tx`${attempts.length} attempts`,
      end: when(at, now),
    },
    created: Math.min(...members.map((t) => t.createdMs ?? 0)),
    touched: at,
  };
}

const memberTitle = (task: AgentTask) =>
  task.batch?.role === "judge"
    ? task.batch.label
      ? `${tx("Judge")} · ${task.batch.label}`
      : tx("Judge")
    : attemptDisplayLabel(task);

const AT_WORK: ReadonlySet<AgentRow["mark"]> = new Set(["working", "waiting", "paused"]);

export function ownRows(input: OwnRowsInput): AgentRow[] {
  const { byCoordinator, nested } = membersByCoordinator(input.tasks);
  const batches = new Map<string, AgentTask[]>();
  for (const task of input.tasks)
    if (task.batch) batches.set(task.batch.id, [...(batches.get(task.batch.id) ?? []), task]);
  const out: Placed[] = [];
  const place = (task: AgentTask, row: AgentRow) =>
    out.push({ row, created: task.createdMs ?? 0, touched: touched(task) });
  const plain = (task: AgentTask): AgentRow => ({
    key: sessionRow(task.id),
    title: taskDisplayTitle(task),
    ...standing(task, input),
  });
  /** A row under `parent`: with it wherever it stands, unless it needs you. */
  const under = (parent: AgentRow, task: AgentTask, title: string) => {
    const { note, ...row } = plain(task);
    place(task, {
      ...row,
      parent: parent.key,
      title,
      ...(row.group === "needs" ? { note } : { group: parent.group }),
    });
  };
  const listed = new Set<string>();
  for (const task of input.tasks) {
    if (nested.has(task.id)) continue;
    const batch = task.batch ? (batches.get(task.batch.id) ?? []) : [];
    if (task.batch && batch.length > 1) {
      if (listed.has(task.batch.id)) continue;
      listed.add(task.batch.id);
      const order = (t: AgentTask) => (t.batch?.role === "judge" ? Number.MAX_SAFE_INTEGER : (t.batch?.index ?? 0));
      const members = [...batch].sort((a, b) => order(a) - order(b));
      const parent = comparison(task.batch.id, members, members.map(plain), input.now);
      out.push(parent);
      for (const member of members) under(parent.row, member, memberTitle(member));
      continue;
    }
    const row = plain(task);
    const members = byCoordinator.get(task.id) ?? [];
    // The coordinator waits while its team works, also when it said something itself today.
    if (row.mark === "done" && members.some((m) => AT_WORK.has(standing(m, input).mark)))
      Object.assign(row, { group: "now", mark: "waiting" });
    place(task, row);
    for (const member of members) under(row, member, member.swarm!.member);
  }
  for (const row of input.external) {
    const ext = row.external!;
    out.push({
      row: {
        key: row.id,
        group: "finished",
        mark: ext.importing ? "working" : "done",
        title: row.title,
        note: tx("not imported"),
        end: when(ext.updatedMs, input.now),
      },
      created: ext.updatedMs,
      touched: ext.updatedMs,
    });
  }
  return inOrder(out);
}

const FIELDS = ["key", "group", "parent", "mark", "title", "note", "end"] as const;

export const sameRows = (a: readonly AgentRow[], b: readonly AgentRow[]): boolean =>
  a.length === b.length && a.every((row, i) => FIELDS.every((field) => row[field] === b[i]![field]));
