/**
 * Work items: what the Agent panel groups sessions under (an issue, a PR, or a branch with no
 * issue). A session's item is the first match of: the ticket of its workflow place (Group under
 * ticket…, the header's Ticket ▾), the user's group, an issue or PR among its
 * session assets, an issue key in its branch name, its branch, else "Not linked yet".
 * Subagents live inside their parent session, so they always sit under its item.
 */
import type { AgentEntry, AgentTask } from "@/bindings";
import { branchIssueKey } from "@/platform/agentWorkItem";
import { compareTaskCreated, compareTaskUpdated, isInterrupted, taskAttentionRank } from "./model";
import type { TaskOrganize } from "./organize";
import type { SessionAssetsData } from "./sessionAssetsModel";

export type WorkItemSource = "ticket" | "group" | "issue" | "pr" | "branchKey" | "branch" | "none";

/** An issue or pull request a session names. */
export interface WorkItemLink {
  kind: "issue" | "pr";
  /** `#8423`, `!12` (GitLab), `ENG-212` (Linear). */
  key: string;
  title: string | null;
  url: string;
  state: string | null;
}

/** What a session's assets say about its work item. */
export interface TaskLinks {
  /** The issue (or, without one, the PR) the session is about. */
  primary: WorkItemLink | null;
  /** The newest pull request the session opened or names. */
  pr: WorkItemLink | null;
}

export interface WorkItem {
  /** Stable id: `group:<id>`, `ref:<KEY>`, `branch:<name>` or `none`. */
  id: string;
  /** What the item is called: `#8447`, `ENG-212`, the group or branch name; empty when not linked. */
  key: string;
  source: WorkItemSource;
  title: string;
  /** The issue or PR page, when known. */
  url: string | null;
  /** The issue's (or PR's) state, when known. */
  state: string | null;
  pr: WorkItemLink | null;
  branch: string | null;
  /** Folder of the item's worktree, when a session runs in one. */
  worktree: string | null;
  /** Sessions, most urgent then most recent first. */
  tasks: AgentTask[];
  /** 0 waits for the user, 1 running, 2 ready, 3 the rest, 4 merged or closed. */
  rank: number;
  updatedMs: number;
}

export const NOT_LINKED = "none";

/**
 * The issue or PR a session is about: the issue it named first (the first prompt's), then the
 * one it created, then its first pull request. Assets come newest first.
 */
export function linksFromAssets(assets: SessionAssetsData | null | undefined): TaskLinks {
  if (!assets) return { primary: null, pr: null };
  const issues = assets.references.filter((r) => r.kind === "issue");
  const issue = issues.at(-1) ?? assets.createdIssues.at(-1);
  const pr = assets.pullRequests[0];
  const primary: WorkItemLink | null = issue
    ? {
        kind: "issue",
        key: issue.idLabel,
        title: issue.hasExplicitTitle ? issue.title : null,
        url: issue.url,
        state: issue.state ?? null,
      }
    : assets.pullRequests.length
      ? linkOfPr(assets.pullRequests.at(-1)!)
      : null;
  return { primary, pr: pr ? linkOfPr(pr) : null };
}

function linkOfPr(pr: SessionAssetsData["pullRequests"][number]): WorkItemLink {
  return { kind: "pr", key: pr.idLabel, title: pr.hasExplicitTitle ? pr.title : null, url: pr.url, state: pr.state };
}

interface Placement {
  id: string;
  key: string;
  source: WorkItemSource;
  link: WorkItemLink | null;
}

const refId = (key: string) => `ref:${key.toUpperCase()}`;

/** Where one session belongs. */
export function placeTask(task: AgentTask, organize: TaskOrganize, links: TaskLinks | null | undefined): Placement {
  const ticket = task.workflow?.ticketKey?.trim();
  if (ticket) return { id: refId(ticket), key: ticket.toUpperCase(), source: "ticket", link: null };
  const groupId = organize.groupOf[task.id];
  const group = groupId ? organize.groups.find((g) => g.id === groupId) : undefined;
  if (group) return { id: `group:${group.id}`, key: group.name, source: "group", link: null };
  const link = links?.primary;
  if (link) return { id: refId(link.key), key: link.key, source: link.kind, link };
  const branchKey = branchIssueKey(task.branch);
  if (branchKey) return { id: refId(branchKey), key: branchKey, source: "branchKey", link: null };
  if (task.branch) return { id: `branch:${task.branch}`, key: task.branch, source: "branch", link: null };
  return { id: NOT_LINKED, key: "", source: "none", link: null };
}

/** Attention order of a session inside the Work view. */
function taskRank(task: AgentTask): number {
  if (task.status === "needsInput") return 0;
  if (task.status === "running" || task.status === "starting") return 1;
  if (task.status === "ready" && !isInterrupted(task)) return 2;
  return 3;
}

const CLOSED_STATES = new Set(["merged", "closed"]);

export interface DeriveOptions {
  organize: TaskOrganize;
  linksOf?: (task: string) => TaskLinks | null | undefined;
}

/** The work items of `tasks`: waiting on the user first, then running, then ready, then by last activity; not linked last. */
export function deriveWorkItems(tasks: Iterable<AgentTask>, { organize, linksOf }: DeriveOptions): WorkItem[] {
  const byId = new Map<string, { placement: Placement; tasks: AgentTask[]; links: TaskLinks[] }>();
  for (const task of tasks) {
    const links = linksOf?.(task.id) ?? null;
    const placement = placeTask(task, organize, links);
    const entry = byId.get(placement.id);
    if (entry) {
      entry.tasks.push(task);
      if (links) entry.links.push(links);
      // A key spelled by an issue link wins over the same key read from a branch.
      if (!entry.placement.link && placement.link) entry.placement = placement;
    } else {
      byId.set(placement.id, { placement, tasks: [task], links: links ? [links] : [] });
    }
  }
  const items = [...byId.values()].map(({ placement, tasks, links }): WorkItem => {
    const sorted = [...tasks].sort((a, b) => taskAttentionRank(a) - taskAttentionRank(b) || compareTaskUpdated(a, b));
    const oldest = [...tasks].sort(compareTaskCreated).at(-1) ?? sorted[0]!;
    const same = (l: WorkItemLink | null) => l && l.key.toUpperCase() === placement.key.toUpperCase();
    const link = placement.link ?? links.map((l) => l.primary).find(same) ?? links.map((l) => l.pr).find(same) ?? null;
    const titled = links.map((l) => l.primary).find((l) => same(l) && l?.title)?.title ?? link?.title ?? null;
    const pr = links.map((l) => l.pr).find((l) => l) ?? (link?.kind === "pr" ? link : null);
    const worktreeTask = sorted.find((t) => t.isolation === "worktree");
    const branchTask = worktreeTask?.branch ? worktreeTask : sorted.find((t) => t.branch);
    const closed = (pr?.state && CLOSED_STATES.has(pr.state)) || (link?.state && CLOSED_STATES.has(link.state));
    const rank = Math.min(...sorted.map(taskRank));
    return {
      id: placement.id,
      key: placement.key,
      source: placement.source,
      title: placement.source === "group" ? placement.key : (titled ?? oldest.title),
      url: link?.url ?? null,
      state: link?.state ?? null,
      pr,
      branch: branchTask?.branch ?? null,
      worktree: worktreeTask?.cwd ?? null,
      tasks: sorted,
      rank: closed && rank >= 2 ? 4 : rank,
      updatedMs: Math.max(...sorted.map((t) => t.updatedMs ?? t.createdMs ?? 0)),
    };
  });
  return items.sort(
    (a, b) => Number(a.id === NOT_LINKED) - Number(b.id === NOT_LINKED) || a.rank - b.rank || b.updatedMs - a.updatedMs,
  );
}

/** Whether `item` matches every word of `query`: keys, titles, branch names and session titles. */
export function matchWorkItem(item: WorkItem, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [item.key, item.title, item.branch ?? "", item.pr?.key ?? "", ...item.tasks.map((t) => t.title)]
    .join("\n")
    .toLowerCase();
  return words.every((w) => text.includes(w));
}

/** The item `task` belongs to. */
export const itemOfTask = (items: readonly WorkItem[], task: string | null | undefined): WorkItem | null =>
  (task && items.find((i) => i.tasks.some((t) => t.id === task))) || null;

/** The item this window is in: the one whose worktree is the project root, else the one of the conversation shown. */
export function currentWorkItem(
  items: readonly WorkItem[],
  projectRoot: string | null | undefined,
  shownTask: string | null | undefined,
): WorkItem | null {
  const here = projectRoot
    ? items.find((i) => i.tasks.some((t) => t.isolation === "worktree" && samePath(t.cwd, projectRoot)))
    : undefined;
  return here ?? itemOfTask(items, shownTask);
}

export const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "") === b.replace(/[\\/]+$/, "");

/** Switch Work Item's list: items waiting on the user first, otherwise in Work view order; filtered by `query`. */
export function switcherItems(items: readonly WorkItem[], query: string): WorkItem[] {
  const shown = items.filter((i) => matchWorkItem(i, query));
  return [...shown.filter((i) => i.rank === 0), ...shown.filter((i) => i.rank !== 0)];
}

/** The row Switch Work Item starts on: the previous item, else the first one that isn't the current one. */
export function switcherPreselect(
  list: readonly WorkItem[],
  previous: string | null | undefined,
  current: string | null | undefined,
): number {
  const at = previous ? list.findIndex((i) => i.id === previous) : -1;
  if (at >= 0) return at;
  const other = list.findIndex((i) => i.id !== current);
  return other >= 0 ? other : 0;
}

/** The session an item opens at: the one waiting on the user, else the most recent. */
export const leadTask = (item: WorkItem): AgentTask | undefined => item.tasks[0];

export type SessionState =
  | "needsInput"
  | "running"
  | "ready"
  | "failed"
  | "limited"
  | "interrupted"
  | "merged"
  | "archived";

/** What a session row says on its right. */
export function sessionState(task: AgentTask, item: Pick<WorkItem, "pr"> | null): SessionState {
  if (isInterrupted(task)) return "interrupted";
  switch (task.status) {
    case "needsInput":
      return "needsInput";
    case "running":
    case "starting":
      return "running";
    case "failed":
      return "failed";
    case "limited":
      return "limited";
    case "archived":
      return "archived";
    case "ready":
      return item?.pr?.state === "merged" ? "merged" : "ready";
  }
}

/** The request a session waits on: the question it asks, else the permission title. */
export function pendingRequest(entries: readonly AgentEntry[] | null | undefined): {
  text: string;
  kind: "question" | "permission";
} | null {
  if (!entries) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type === "question" && e.chosen === null) {
      return { text: e.questions[0]?.question || e.title, kind: "question" };
    }
    if (e.type !== "permission" || e.chosen !== null) continue;
    const question = e.questions?.[0]?.question;
    if (question) return { text: question, kind: "question" };
    if (e.form) return { text: e.title, kind: "question" };
    return { text: e.command ?? e.title, kind: "permission" };
  }
  return null;
}
