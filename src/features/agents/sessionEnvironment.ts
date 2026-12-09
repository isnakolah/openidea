/**
 * A session's environment: the checkout it is attached to (its worktree, else the branch of its
 * pull request or its ticket), what the window must do to show it, and whether that checkout
 * may be pulled. Pure decisions; `sessionEnvironmentSwitch.ts` carries them out.
 */
import type { AgentTask, Branch, BranchInfo, SessionTag, Worktree } from "@/bindings";
import { basename, dirname } from "@/platform/project";
import { branchTicket, ticketKeyOf } from "./sessions/workflowModel";
import { samePath } from "./workItems";

type EnvTask = Pick<AgentTask, "isolation" | "cwd" | "branch" | "title" | "workflow">;

/** Where a session works: its own worktree, or a branch it is attached to (which may have none yet). */
export type IntendedCheckout =
  | { kind: "worktree"; path: string; branch: string | null }
  | { kind: "branch"; branch: string; source: "pr" | "ticket" | "task" };

/** What the IDE found out about the session's branch: its PR's source branch and the repository's branches. */
export interface BranchFacts {
  prBranch?: string | null;
  branches?: readonly Pick<Branch, "name" | "remote" | "lastCommitMs">[];
}

/** Branches a session isn't "attached to" even when it started on them: the trunk. */
const TRUNKS = new Set(["main", "master", "trunk", "develop", "dev", "HEAD"]);

export const isTrunk = (branch: string | null | undefined) => !branch || TRUNKS.has(branch.replace(/^[^/]+\//, ""));

/** `[CRT-719] …` or `CRT-719: …` at the start of a title. */
const TITLE_KEY = /^\s*\[?([A-Za-z][A-Za-z0-9]{1,9}-[1-9]\d{0,6})\]?(?:[\s:·-]|$)/;
/** `[CRT-511] PR 8183 · …`: the chat name of a review. */
const REVIEW_TITLE = /^\s*\[[^\]]+\]\s*PR\s+\d+/i;

/** The ticket a session's title or branch names, and the tag its title implies, for a session without a ticket. */
export function detectTicket(
  task: Pick<AgentTask, "title" | "branch" | "workflow">,
): { key: string; tag: SessionTag | null } | null {
  if (task.workflow?.ticketKey) return null;
  const fromTitle = ticketKeyOf(TITLE_KEY.exec(task.title ?? "")?.[1] ?? null);
  if (fromTitle) {
    // A `[KEY] …` chat name is the ticket flow's: a review names its PR, else it is the task itself.
    const bracketed = /^\s*\[/.test(task.title ?? "");
    const tag: SessionTag | null = bracketed ? (REVIEW_TITLE.test(task.title ?? "") ? "review" : "task") : null;
    return { key: fromTitle, tag: task.workflow?.tag ? null : tag };
  }
  const fromBranch = branchTicket(task);
  return fromBranch ? { key: fromBranch, tag: null } : null;
}

/** The session's ticket: its workflow's, else the one its title or branch names. */
export function ticketOfSession(task: Pick<AgentTask, "title" | "branch" | "workflow">): string | null {
  return ticketKeyOf(task.workflow?.ticketKey ?? null) ?? detectTicket(task)?.key ?? null;
}

const localName = (b: Pick<Branch, "name" | "remote">) => (b.remote ? b.name.replace(/^[^/]+\//, "") : b.name);

/** The branch of ticket `key` among `branches` (`feature/CRT-719-…`, local or remote): local first, then the newest. */
export function ticketBranch(branches: BranchFacts["branches"], key: string): string | null {
  const matches = (branches ?? []).filter((b) => branchTicket({ branch: localName(b) }) === key);
  matches.sort((a, b) => Number(a.remote) - Number(b.remote) || (b.lastCommitMs ?? 0) - (a.lastCommitMs ?? 0));
  const best = matches[0];
  return best ? localName(best) : null;
}

/**
 * The checkout session `task` is attached to: its worktree; else its pull request's source
 * branch; else its own branch when that is a topic branch of the same ticket; else the branch
 * named for its ticket, when one exists. Null for a session on the trunk with nothing to go on.
 */
export function intendedCheckout(task: EnvTask, facts: BranchFacts = {}): IntendedCheckout | null {
  if (task.isolation === "worktree") return { kind: "worktree", path: task.cwd, branch: task.branch ?? null };
  if (facts.prBranch && !isTrunk(facts.prBranch)) return { kind: "branch", branch: facts.prBranch, source: "pr" };
  const key = ticketOfSession(task);
  const own = task.branch && !isTrunk(task.branch) ? task.branch : null;
  // The branch a session in the shared checkout started on may be another ticket's (the
  // checkout moved on since): only one of its own ticket counts.
  if (own && (!key || branchTicket({ branch: own }) === key)) return { kind: "branch", branch: own, source: "task" };
  const named = key ? ticketBranch(facts.branches, key) : null;
  if (named && !isTrunk(named)) return { kind: "branch", branch: named, source: "ticket" };
  return null;
}

/** The managed worktrees folder of the repository whose main checkout is `main`: `../<Repo>.worktrees`. */
export const worktreesDirOf = (main: string) => `${dirname(main)}/${basename(main)}.worktrees`;

/** The folder a branch's worktree gets in the managed folder: the ticket key, else the branch as a slug. */
export function worktreeFolder(key: string | null, branch: string): string {
  if (key) return key;
  const slug = branch
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return slug || "branch";
}

/** What the window does to show a session's checkout. */
export type WindowPlan =
  /** The window shows the checkout (`path`) already. */
  | { kind: "stay"; path: string }
  /** Another checkout already has it: show that one. */
  | { kind: "show"; path: string; branch: string | null }
  /** Move the session (in the shared checkout) into a worktree for the branch, then show it. */
  | { kind: "moveSession"; branch: string; folder: string };

export interface WindowFacts {
  /** The window's roots: its project and its workspace's projects. */
  shown: readonly string[];
  worktrees: readonly Pick<Worktree, "path" | "branch" | "main">[];
  ticketKey: string | null;
}

const shows = (shown: readonly string[], path: string) => shown.some((p) => samePath(p, path));

/** How the window gets to `intended`; a session in the shared checkout is moved only into the managed worktrees folder. */
export function planWindow(intended: IntendedCheckout, facts: WindowFacts): WindowPlan {
  if (intended.kind === "worktree")
    return shows(facts.shown, intended.path)
      ? { kind: "stay", path: intended.path }
      : { kind: "show", path: intended.path, branch: intended.branch };
  const holder = facts.worktrees.find((w) => w.branch === intended.branch);
  if (holder && shows(facts.shown, holder.path)) return { kind: "stay", path: holder.path };
  const main = facts.worktrees.find((w) => w.main)?.path ?? null;
  const managed = main ? worktreesDirOf(main) : null;
  // The session works in the shared checkout: it follows its branch into a worktree of its own,
  // so the checkout's uncommitted work stays where it is.
  if (holder && !holder.main && managed && samePath(dirname(holder.path), managed))
    return { kind: "moveSession", branch: intended.branch, folder: basename(holder.path) };
  if (holder) return { kind: "show", path: holder.path, branch: intended.branch };
  return { kind: "moveSession", branch: intended.branch, folder: worktreeFolder(facts.ticketKey, intended.branch) };
}

/** What happens to the checkout's upstream after a fetch. */
export type PullDecision =
  | { kind: "upToDate" }
  | { kind: "pull"; commits: number }
  /** Behind, but local changes would be in the way: offer Pull / Show changes. */
  | { kind: "localChanges"; commits: number }
  /** Behind and ahead: a merge or rebase is the user's call. */
  | { kind: "diverged"; commits: number }
  /** The agent is editing this checkout right now. */
  | { kind: "busy"; commits: number }
  | { kind: "noUpstream" };

export function pullDecision(
  info: Pick<BranchInfo, "head" | "upstream" | "ahead" | "behind" | "operation"> | null,
  uncommitted: number,
  turnRunningHere: boolean,
): PullDecision {
  if (!info?.head || !info.upstream) return { kind: "noUpstream" };
  const commits = info.behind;
  if (commits <= 0) return { kind: "upToDate" };
  if (turnRunningHere) return { kind: "busy", commits };
  if (info.ahead > 0) return { kind: "diverged", commits };
  if (uncommitted > 0 || info.operation) return { kind: "localChanges", commits };
  return { kind: "pull", commits };
}

/** Whether the agent of `task` is in a turn (it may be editing its checkout). */
export const turnRunning = (task: Pick<AgentTask, "status">) =>
  task.status === "running" || task.status === "starting" || task.status === "needsInput";
