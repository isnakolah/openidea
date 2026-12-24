/**
 * Sessions (⇧⌘I, ⌥⇧N): what its list shows. Sessions by when they were last worked on (today,
 * earlier this week, older), each row saying its own state; what the IDE suggests starting, then
 * sessions whose worktree was removed. While the user types, the new session first and the
 * sessions matching the text below it.
 */
import type { AgentTask, AgentWorkStatus, ExternalSession } from "@/bindings";
import { relativePath } from "@/platform/project";
import { withoutName } from "@/platform/titles";
import type { IconName } from "@/ui/icons";
import { backgroundTaskIcon, hasBackgroundTasks, isInterrupted, taskDisplayTitle, type TaskListState } from "../model";
import { matchWorkItem, type WorkItem } from "../workItems";
import type { Awaiting } from "./attention";
import { tagOf, ticketKeyOf, type SessionsGrouping, type TagFilter } from "./workflowModel";

export type SessionGroup =
  | "needs"
  | "running"
  | "ready"
  | "ticket"
  | "noTicket"
  | "reviewGroup"
  | "suggestions"
  | "removed"
  | "external"
  | "new"
  | "matching"
  | "today"
  | "week"
  | "older";

export type RowKind = "waiting" | "failed" | "running" | "ready" | "removed" | "external" | "new" | "suggestion";

/** The chip before the branch: where the session works. An external row names its agent instead. */
export type PlaceChip = "worktree" | "local" | "removed" | "new" | "suggestion" | "external";

export type Tone = "orange" | "green" | "grey";

export interface Suggestion {
  id: string;
  icon: string;
  text: string;
  /** Where it comes from: the Problems tool window, a TODO's file and line. */
  source: string;
  prompt: string;
}

export interface SessionRow {
  /** The task id, `new`, or `suggest:<id>`. */
  id: string;
  kind: RowKind;
  task: AgentTask | null;
  suggestion: Suggestion | null;
  title: string;
  tag: "current" | "previous" | null;
  chip: PlaceChip;
  issue: string | null;
  /** The branch, "main checkout", or where a new session or a suggestion comes from. */
  place: string;
  work: { label: string; tone: Tone } | null;
  /** A session of this project that another app recorded and no task holds yet. */
  external?: ExternalRow;
  /** A swarm's seat: its coordinator shows the swarm, with the team's status when one stands out. */
  swarm?: { coordinator: boolean; status?: TaskListState["swarmStatus"] };
  /** A ready session whose work still runs in the background: the icon that says what runs. */
  background?: IconName;
}

/** What a Not imported row needs to show, import and fork its session. */
export interface ExternalRow {
  provider: string;
  sessionId: string;
  cwd: string | null;
  updatedMs: number;
  /** Open in another app: importing would let both write to it, so activating forks a copy. */
  inUse: boolean;
  /** Whether its agent can fork it; one that can't (an ACP-listed session) is imported even in use. */
  forkable: boolean;
  /** The agent's name, shown on the row; null for Claude, the usual case. */
  providerName: string | null;
  importing: boolean;
}

export interface RowGroup {
  group: SessionGroup;
  rows: SessionRow[];
  /** A ticket group's key (`CRT-719`) and the ticket's title, when known. */
  ticket?: { key: string; title: string | null };
  /** A review group's name (`[review] group` of the workflow). */
  name?: string;
}

/** What the rows say about where a session works; tasks without a status yet show as they are. */
export interface ListInput {
  tasks: readonly AgentTask[];
  status: ReadonlyMap<string, AgentWorkStatus>;
  items: readonly WorkItem[];
  /** Task ids waiting on a question or permission. */
  waiting: ReadonlySet<string>;
  /** Tasks waiting for the user to commit or push what they prepared. */
  awaiting?: ReadonlyMap<string, Awaiting>;
  current: string | null;
  previous: string | null;
  query: string;
  suggestions: readonly Suggestion[];
  /** Where a new session would run: "new worktree from main", "main checkout". */
  newPlace: string;
  /** By ticket (projects with a workflow) or by status (the default). */
  grouping?: SessionsGrouping;
  /** Only sessions with this tag; all when left out. */
  tag?: TagFilter;
  /** The workflow's `[review] group`: review sessions without a ticket are listed under it. */
  reviewGroup?: string | null;
  /** The time the recency groups count from; now when left out. */
  now?: number;
}

const ISSUE_SOURCES = new Set(["ticket", "issue", "pr", "branchKey"]);

export function issueOf(items: readonly WorkItem[], task: string): string | null {
  const item = items.find((i) => i.tasks.some((t) => t.id === task));
  return item && ISSUE_SOURCES.has(item.source) ? item.key : null;
}

export function isRemoved(task: AgentTask, status: AgentWorkStatus | undefined): boolean {
  return task.isolation === "worktree" && !!status?.worktreeRemoved;
}

export function rowKind(task: AgentTask, status: AgentWorkStatus | undefined, waiting: boolean): RowKind {
  if (isRemoved(task, status)) return "removed";
  if (waiting || task.status === "needsInput") return "waiting";
  if (task.status === "running" || task.status === "starting") return "running";
  if (task.status === "failed" || task.status === "limited" || isInterrupted(task)) return "failed";
  return "ready";
}

/** The work a session hasn't landed: unmerged commits first, then uncommitted files. */
export function workOf(task: AgentTask, status: AgentWorkStatus | undefined): SessionRow["work"] {
  if (task.isolation !== "worktree") return { label: "Nothing to merge", tone: "grey" };
  if (!status) return null;
  if (status.unmerged > 0) return { label: "Not merged", tone: "orange" };
  if (status.commits > 0 || (status.worktreeRemoved && !status.branchExists && status.removedMs != null))
    return { label: "Merged", tone: "green" };
  if (status.uncommitted > 0) return { label: "Not committed", tone: "orange" };
  return { label: "Nothing to merge", tone: "grey" };
}

function placeOf(task: AgentTask, status: AgentWorkStatus | undefined): string {
  if (task.isolation !== "worktree") return "main checkout";
  // The IDE deletes a removed worktree's branch only once it is merged.
  if (isRemoved(task, status) && status && !status.branchExists)
    return status.removedMs != null ? `merged into ${status.target ?? "main"}` : "branch deleted";
  if (isRemoved(task, status) && status?.commits && !status.unmerged && status.target)
    return `merged into ${status.target}`;
  return task.branch ?? "";
}

/** What a row says in place of its unlanded work while the session waits on a commit or push it prepared. */
export const AWAITING_WORK: Record<Awaiting, string> = {
  commit: "Needs you: Commit",
  push: "Needs you: Push",
};

/** The row of `task`, as Sessions' list shows it. */
export function taskRow(task: AgentTask & TaskListState, input: ListInput): SessionRow {
  const status = input.status.get(task.id);
  const awaits = task.status === "archived" ? undefined : input.awaiting?.get(task.id);
  const kind = rowKind(task, status, input.waiting.has(task.id) || !!awaits);
  return {
    id: task.id,
    kind,
    task,
    suggestion: null,
    title: taskDisplayTitle(task),
    tag: task.id === input.current ? "current" : task.id === input.previous ? "previous" : null,
    chip: kind === "removed" ? "removed" : task.isolation === "worktree" ? "worktree" : "local",
    issue: issueOf(input.items, task.id),
    place: placeOf(task, status),
    work: awaits && kind === "waiting" ? { label: AWAITING_WORK[awaits], tone: "orange" } : workOf(task, status),
    ...(task.swarm ? { swarm: { coordinator: task.swarm.member === "coordinator", status: task.swarmStatus } } : {}),
    ...(task.status === "ready" && hasBackgroundTasks(task) ? { background: backgroundTaskIcon(task) } : {}),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a session was last worked on, as Sessions groups it: today, the six days before, or older. */
export function recencyOf(ms: number, now: number): "today" | "week" | "older" {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (ms >= start.getTime()) return "today";
  if (ms >= start.getTime() - 6 * DAY_MS) return "week";
  return "older";
}

/** The sessions by when they were last worked on, newest first; each row keeps its own state. */
function recentGroups(rows: readonly SessionRow[], now: number): RowGroup[] {
  return (["today", "week", "older"] as const).map((group) => ({
    group,
    rows: rows.filter((r) => recencyOf(r.task?.updatedMs ?? r.task?.createdMs ?? 0, now) === group),
  }));
}

const byRecent = (a: SessionRow, b: SessionRow) => (b.task?.updatedMs ?? 0) - (a.task?.updatedMs ?? 0);

/** The first line of the typed text, as the new session's row says it. */
export const newTitle = (query: string) => query.trim().split("\n")[0] ?? "";

/** Whether `task` matches every word of `query`, as Sessions' list and the Agents panel search. */
export function matchesSession(task: AgentTask, items: readonly WorkItem[], query: string): boolean {
  const item = items.find((i) => i.tasks.some((t) => t.id === task.id));
  if (item) return matchWorkItem({ ...item, tasks: [task] }, query);
  const text = `${task.title}\n${task.branch ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
}

const lastActive = (rows: readonly SessionRow[]) => Math.max(0, ...rows.map((r) => r.task?.updatedMs ?? 0));

/** Sessions under the ticket they work on, the most recently active ticket first, then those without one. */
function ticketGroups(
  rows: readonly SessionRow[],
  items: readonly WorkItem[],
  reviewGroup: string | null = null,
): RowGroup[] {
  const byKey = new Map<string, SessionRow[]>();
  const none: SessionRow[] = [];
  const reviews: SessionRow[] = [];
  for (const row of rows) {
    // A review without a Jira ticket (its branch may name only the pull request) joins the review group.
    if (reviewGroup && tagOf(row.task) === "review" && !ticketKeyOf(row.issue)) {
      reviews.push(row);
      continue;
    }
    if (!row.issue) {
      none.push(row);
      continue;
    }
    const list = byKey.get(row.issue);
    if (list) list.push(row);
    else byKey.set(row.issue, [row]);
  }
  const groups = [...byKey.entries()]
    .map(([key, list]): RowGroup => {
      const item = items.find((i) => i.key === key && ISSUE_SOURCES.has(i.source));
      // A work item without a linked issue is named after a session, which isn't the ticket's title.
      const title = item && item.title !== key && !item.tasks.some((t) => t.title === item.title) ? item.title : null;
      return { group: "ticket", rows: list, ticket: { key, title: title && (withoutName(key, title) || null) } };
    })
    .sort((a, b) => lastActive(b.rows) - lastActive(a.rows));
  if (reviews.length) groups.push({ group: "reviewGroup", rows: reviews, name: reviewGroup! });
  if (none.length) groups.push({ group: "noTicket", rows: none });
  return groups;
}

export function sessionGroups(input: ListInput): RowGroup[] {
  const tag = input.tag ?? "all";
  const live = input.tasks.filter((t) => t.status !== "archived" && (tag === "all" || tagOf(t) === tag));
  const query = input.query.trim();
  if (query) {
    const newRow: SessionRow = {
      id: "new",
      kind: "new",
      task: null,
      suggestion: null,
      title: newTitle(query),
      tag: null,
      chip: "new",
      issue: null,
      place: input.newPlace,
      work: null,
    };
    const matching = live
      .filter((t) => matchesSession(t, input.items, query))
      .map((t) => taskRow(t, input))
      .sort(byRecent);
    return [
      { group: "new", rows: [newRow] },
      { group: "matching", rows: matching },
    ];
  }
  const rows = live.map((t) => taskRow(t, input)).sort(byRecent);
  const groups: RowGroup[] =
    input.grouping === "ticket"
      ? ticketGroups(
          rows.filter((r) => r.kind !== "removed"),
          input.items,
          input.reviewGroup ?? null,
        )
      : recentGroups(
          rows.filter((r) => r.kind !== "removed"),
          input.now ?? Date.now(),
        );
  // A tag filter shows tagged sessions only: what the IDE suggests has no tag yet.
  if (tag === "all")
    groups.push({
      group: "suggestions",
      rows: input.suggestions.map((s) => ({
        id: `suggest:${s.id}`,
        kind: "suggestion",
        task: null,
        suggestion: s,
        title: s.text,
        tag: null,
        chip: "suggestion",
        issue: null,
        place: s.source,
        work: null,
      })),
    });
  groups.push({
    group: "removed",
    rows: rows.filter((r) => r.kind === "removed"),
  });
  return groups.filter((g) => g.rows.length > 0);
}

/**
 * The row Sessions starts on: the one asked for, the new session while typing, else the session
 * shown before the current one (so Enter goes back to it), else the current one. Sessions that
 * need the user keep their dot and group; they don't take the selection.
 */
export function initialRow(groups: readonly RowGroup[], wanted: string | null, previous: string | null): string | null {
  const rows = groups.flatMap((g) => g.rows);
  const find = (id: string | null) => (id ? rows.find((r) => r.id === id)?.id : undefined);
  return (
    find(wanted) ?? find("new") ?? find(previous) ?? rows.find((r) => r.tag === "current")?.id ?? rows[0]?.id ?? null
  );
}

/** A session that already works on what the user types, with commits not merged yet. */
export function similarSession(groups: readonly RowGroup[], status: ReadonlyMap<string, AgentWorkStatus>) {
  const matching = groups.find((g) => g.group === "matching")?.rows ?? [];
  return matching.find((r) => r.task && (status.get(r.task.id)?.unmerged ?? 0) > 0) ?? null;
}

/** The row id of an external session; never a task id (those are bare uuids). */
export const externalRowId = (provider: string, sessionId: string) => `external:${provider}:${sessionId}`;

/** Whether an external session's title has every word of `query`, as the session rows match. */
export function matchesExternal(session: Pick<ExternalSession, "title">, query: string): boolean {
  const title = session.title.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => title.includes(w));
}

export interface ExternalInput {
  /** The project's external sessions as the backend listed them (it leaves out those tasks hold). */
  external: readonly ExternalSession[];
  /** `provider:sessionId` keys being imported or forked. */
  importing: ReadonlySet<string>;
  query: string;
  root: string | undefined;
  providerName: (provider: string) => string;
}

/**
 * The Not imported group's rows, newest first. The backend lists only sessions no task holds and
 * an import drops its session from the list, so every row is one the IDE has not adopted yet.
 */
export function externalRows(input: ExternalInput): SessionRow[] {
  const query = input.query.trim();
  return input.external
    .filter((s) => !query || matchesExternal(s, query))
    .map((s) => {
      const importing = input.importing.has(`${s.provider}:${s.sessionId}`);
      const cwd = s.cwd ?? null;
      return {
        id: externalRowId(s.provider, s.sessionId),
        kind: "external" as const,
        task: null,
        suggestion: null,
        title: s.title.trim() || s.sessionId,
        tag: null,
        chip: "external" as const,
        issue: null,
        place: !cwd || cwd === input.root ? "" : input.root ? relativePath(input.root, cwd) : cwd,
        work: importing
          ? {
              label: s.inUse && s.forkable ? "Forking…" : "Importing…",
              tone: "grey" as const,
            }
          : s.inUse
            ? { label: "In use", tone: "orange" as const }
            : null,
        external: {
          provider: s.provider,
          sessionId: s.sessionId,
          cwd,
          updatedMs: s.updatedMs ?? 0,
          inUse: s.inUse,
          forkable: s.forkable,
          providerName: s.provider === "claude" ? null : input.providerName(s.provider),
          importing,
        },
      };
    })
    .sort((a, b) => b.external.updatedMs - a.external.updatedMs);
}
