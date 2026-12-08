/**
 * The title-bar agent widget's model: which agent event is the most urgent (needs you,
 * failed, ready, working, quiet), the short work-item key it names, and the lists the
 * activity card and the launcher show. Pure: the components read the store and pass it in.
 */
import type { AgentChange, AgentEntry, AgentLimit, AgentTask } from "@/bindings";
import { branchIssueKey } from "@/platform/agentWorkItem";
import type { tx as Tx } from "@/platform/i18n";
import { asksInCard, type PermissionEntry } from "./permission";
import { ACTIVITY_STATUS, activityOf } from "./workingStatus";

export type QuestionEntry = Extract<AgentEntry, { type: "question" }>;
export type PlanEntry = Extract<AgentEntry, { type: "plan" }>;
/** A request the agent waits on: a permission, a question or a form. */
export type PendingRequest = PermissionEntry | QuestionEntry;
/**
 * What a waiting request asks: answered in a form, allowed (a command, a tool call), or a commit
 * the agent prepared for the user to make (`prepare_commit`).
 */
export type RequestKind = "question" | "command" | "tool" | "commit" | "push" | "unknown";

export type WidgetState =
  | { kind: "needs"; task: AgentTask; request: RequestKind; item: string; more: number }
  | { kind: "failed"; task: AgentTask; limited: boolean; item: string }
  /** `changed`: it changed files, so there is something to review (else only its answer to read). */
  | { kind: "ready"; task: AgentTask; item: string; added: number | null; removed: number | null; changed: boolean }
  | { kind: "working"; task: AgentTask; step: Step | null; running: number }
  | { kind: "quiet" };

/** What a running task does now: a tool call's own title, or a status from the catalog. */
export type Step = { title: string } | { status: string };

export interface WidgetInput {
  tasks: Iterable<AgentTask>;
  unread: ReadonlySet<string>;
  entries: ReadonlyMap<string, readonly AgentEntry[]>;
  changes: ReadonlyMap<string, readonly AgentChange[]>;
  /** Tasks whose prepared commit waits for the user in the Commit window. */
  awaitingCommit?: ReadonlySet<string>;
  /** Tasks whose prepared push waits for the user in the Push dialog. */
  awaitingPush?: ReadonlySet<string>;
}

const ITEM_MAX = 24;
const updated = (t: AgentTask) => t.updatedMs ?? t.createdMs ?? 0;
const newestFirst = (a: AgentTask, b: AgentTask) => updated(b) - updated(a);
const oldestFirst = (a: AgentTask, b: AgentTask) => updated(a) - updated(b);

/**
 * The work item a task belongs to, as a short key: `agent/8447-fix` → `#8447`,
 * `agent/eng-212-stack` → `ENG-212`, `#8423` or `ENG-212` in its title; otherwise its title, shortened.
 */
export function workItemKey(task: Pick<AgentTask, "branch" | "title">, max = ITEM_MAX): string {
  const branched = branchIssueKey(task.branch);
  if (branched) return branched;
  const titled = /(?:^|[\s(])#(\d+)\b/.exec(task.title) ?? /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/.exec(task.title);
  if (titled) return titled[0].trim().replace(/^\(/, "");
  const title = task.title.trim();
  return title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title;
}

/** The first request the agent waits on in this conversation, if its entries are loaded. */
export function pendingRequest(entries: readonly AgentEntry[] | undefined): PendingRequest | null {
  return (
    entries?.find(
      (e): e is PendingRequest => (e.type === "permission" || e.type === "question") && e.chosen === null,
    ) ?? null
  );
}

export function requestKind(entry: PendingRequest | null): RequestKind {
  if (!entry) return "unknown";
  if (entry.type === "question" || asksInCard(entry)) return "question";
  return entry.command ? "command" : "tool";
}

const running = (t: AgentTask) => t.status === "running" || t.status === "starting";

/**
 * Tasks waiting on the user, longest waiting first: a permission, a question asked while it works,
 * or a commit it prepared.
 */
export function waitingTasks(
  input: Pick<WidgetInput, "tasks" | "entries" | "awaitingCommit" | "awaitingPush">,
): AgentTask[] {
  return [...input.tasks]
    .filter(
      (t) =>
        t.status === "needsInput" ||
        (running(t) && pendingRequest(input.entries.get(t.id))?.type === "question") ||
        (t.status !== "archived" && (!!input.awaitingCommit?.has(t.id) || !!input.awaitingPush?.has(t.id))),
    )
    .sort(oldestFirst);
}

/** What waiting task `task` asks of the user: its pending request, else its prepared commit. */
export function waitKind(
  task: AgentTask,
  input: Pick<WidgetInput, "entries" | "awaitingCommit" | "awaitingPush">,
): RequestKind {
  const pending = pendingRequest(input.entries.get(task.id));
  if (!pending && input.awaitingCommit?.has(task.id)) return "commit";
  if (!pending && input.awaitingPush?.has(task.id)) return "push";
  return requestKind(pending);
}

/** Tasks at work (not waiting on the user), most recently active first. */
export const runningTasks = (tasks: Iterable<AgentTask>): AgentTask[] => [...tasks].filter(running).sort(newestFirst);

/** Finished tasks the user hasn't looked at yet, newest first. */
export const readyTasks = (input: Pick<WidgetInput, "tasks" | "unread">): AgentTask[] =>
  [...input.tasks].filter((t) => t.status === "ready" && input.unread.has(t.id)).sort(newestFirst);

/** Tasks that stopped on an error or a usage limit the user hasn't seen, newest first. */
export const failedTasks = (input: Pick<WidgetInput, "tasks" | "unread">): AgentTask[] =>
  [...input.tasks]
    .filter((t) => (t.status === "failed" || t.status === "limited") && input.unread.has(t.id))
    .sort(newestFirst);

/** Lines added and removed across the task's changed files; null until they are read. */
/** Whether a task left changes to review: none until its changes are known. */
export const hasChangesToReview = (changes: readonly AgentChange[] | undefined): boolean => !!changes?.length;

export function diffSize(changes: readonly AgentChange[] | undefined): { added: number; removed: number } | null {
  if (!changes) return null;
  return changes.reduce((sum, c) => ({ added: sum.added + c.added, removed: sum.removed + c.removed }), {
    added: 0,
    removed: 0,
  });
}

/** What the agent does now: its latest tool call still at work, else what its latest output says. */
export function currentStep(entries: readonly AgentEntry[] | undefined): Step | null {
  if (!entries?.length) return null;
  const turnStart = entries.findLastIndex((e) => e.type === "user");
  const turn = entries.slice(turnStart + 1);
  const tool = turn.findLast(
    (e): e is Extract<AgentEntry, { type: "tool" }> =>
      e.type === "tool" && (e.status === "running" || e.status === "pending"),
  );
  if (tool?.title.trim()) return { title: tool.title.trim() };
  const activity = activityOf(turn);
  return activity ? { status: ACTIVITY_STATUS[activity] } : null;
}

/** The latest plan's progress, or null when the agent made none. */
export function planProgress(entries: readonly AgentEntry[] | undefined): { done: number; total: number } | null {
  const plan = entries?.findLast((e): e is PlanEntry => e.type === "plan");
  if (!plan?.items.length) return null;
  return { done: plan.items.filter((i) => i.status === "completed").length, total: plan.items.length };
}

/** When the current turn started: the last message the user sent, else when the task was made. */
export function turnStartedMs(task: AgentTask, entries: readonly AgentEntry[] | undefined): number | null {
  const sent = entries?.findLast((e): e is Extract<AgentEntry, { type: "user" }> => e.type === "user")?.sentMs;
  return sent ?? task.createdMs ?? null;
}

/** The widget's state: the first rule that matches of needs you, failed, ready, working, quiet. */
export function widgetState(input: WidgetInput): WidgetState {
  const tasks = [...input.tasks].filter((t) => t.status !== "archived");
  const scoped = { ...input, tasks };
  const waiting = waitingTasks(scoped);
  if (waiting.length) {
    const task = waiting[0]!;
    return {
      kind: "needs",
      task,
      request: waitKind(task, input),
      item: workItemKey(task),
      more: waiting.length - 1,
    };
  }
  const failed = failedTasks(scoped)[0];
  if (failed) return { kind: "failed", task: failed, limited: failed.status === "limited", item: workItemKey(failed) };
  const ready = readyTasks(scoped)[0];
  if (ready) {
    const changes = input.changes.get(ready.id);
    const size = diffSize(changes);
    return {
      kind: "ready",
      task: ready,
      item: workItemKey(ready),
      added: size?.added ?? null,
      removed: size?.removed ?? null,
      changed: hasChangesToReview(changes),
    };
  }
  const active = runningTasks(tasks);
  if (active.length) {
    const task = active[0]!;
    return { kind: "working", task, step: currentStep(input.entries.get(task.id)), running: active.length };
  }
  return { kind: "quiet" };
}

/** Tells two states apart by what the widget shows, so new task data alone doesn't count as a change. */
export function widgetKey(state: WidgetState): string {
  switch (state.kind) {
    case "needs":
      return `needs:${state.task.id}:${state.request}:${state.more}`;
    case "failed":
      return `failed:${state.task.id}:${state.limited}`;
    case "ready":
      return `ready:${state.task.id}:${state.added}:${state.removed}:${state.changed}`;
    case "working": {
      const step = state.step ? ("title" in state.step ? state.step.title : state.step.status) : "";
      return `working:${state.task.id}:${step}:${state.running}`;
    }
    case "quiet":
      return "quiet";
  }
}

/** How long a new label waits: it shows at once unless the previous one changed under `interval` ago. */
export function labelDelay(lastChangeMs: number | null, nowMs: number, interval = 2000): number {
  if (lastChangeMs === null) return 0;
  return Math.max(0, lastChangeMs + interval - nowMs);
}

export interface WidgetLabel {
  /** The verb, or what the agent does: kept when the window is narrow. */
  verb: string;
  /** The work item, dropped first when the window is narrow. */
  item: string | null;
  /** `+2` more waiting, `+42 −7`, or the running count. */
  badge: string | null;
  /** The whole sentence: tooltip and accessible name. */
  sentence: string;
}

export const diffLabel = (added: number, removed: number) => `+${added} −${removed}`;

/** The widget's words for `state`, translated with `tx`. */
export function widgetLabel(
  state: WidgetState,
  tx: typeof Tx,
  agentName: (provider: string) => string,
  quietAgent: string | null = null,
): WidgetLabel {
  switch (state.kind) {
    case "needs": {
      const { item, more } = state;
      const [verb, sentence] =
        state.request === "command"
          ? [tx("Allow command"), tx`Allow command for ${item}`]
          : state.request === "tool"
            ? [tx("Allow tool call"), tx`Allow tool call for ${item}`]
            : state.request === "commit"
              ? [tx("Waiting for you"), tx`${item} is waiting for you to commit`]
              : state.request === "push"
                ? [tx("Waiting for you"), tx`${item} is waiting for you to push`]
                : [tx("Answer"), tx`Answer ${item}`];
      return {
        verb,
        item,
        badge: more ? `+${more}` : null,
        sentence: more ? tx`${sentence}, ${more} more waiting on you` : sentence,
      };
    }
    case "failed": {
      if (state.limited) {
        const agent = agentName(state.task.provider);
        return {
          verb: tx("Usage limit"),
          item: agent,
          badge: null,
          sentence: tx`${agent} reached its usage limit`,
        };
      }
      return { verb: tx("Failed"), item: state.item, badge: null, sentence: tx`Agent task ${state.item} failed` };
    }
    case "ready": {
      // Nothing changed: there is nothing to review, only the answer to read.
      if (!state.changed)
        return { verb: tx("Done"), item: state.item, badge: null, sentence: tx`${state.item} finished` };
      const diff = state.added !== null && state.removed !== null ? diffLabel(state.added, state.removed) : null;
      const sentence = tx`Review ${state.item}`;
      return { verb: tx("Review"), item: state.item, badge: diff, sentence: diff ? `${sentence} ${diff}` : sentence };
    }
    case "working": {
      const step = state.step ? ("title" in state.step ? state.step.title : tx(state.step.status)) : tx("Working…");
      return {
        verb: step,
        item: null,
        badge: String(state.running),
        sentence: tx`${step}, ${state.running} running`,
      };
    }
    case "quiet":
      return {
        verb: tx("New Task"),
        item: null,
        badge: null,
        sentence: quietAgent ? tx`New Agent Task with ${quietAgent}` : tx("New Agent Task"),
      };
  }
}

/** Sum of today's session costs in one currency (the most common one), or null without any. */
export function costToday(tasks: Iterable<AgentTask>, now = Date.now()): { amount: number; currency: string } | null {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const totals = new Map<string, number>();
  for (const t of tasks) {
    const cost = t.usage?.cost;
    if (!cost || cost.amount == null || updated(t) < start.getTime()) continue;
    totals.set(cost.currency, (totals.get(cost.currency) ?? 0) + cost.amount);
  }
  const [currency, amount] = [...totals].sort((a, b) => b[1] - a[1])[0] ?? [];
  return currency === undefined || amount === undefined ? null : { amount, currency };
}

/** Each agent's reported limits, highest use first, for agents that reported any. */
export function limitRows(
  limits: ReadonlyMap<string, readonly AgentLimit[]>,
): { provider: string; limit: AgentLimit }[] {
  const rows: { provider: string; limit: AgentLimit }[] = [];
  for (const [provider, list] of limits) {
    const top = [...list].sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0))[0];
    if (top && top.usedPercent !== null) rows.push({ provider, limit: top });
  }
  return rows;
}
