/**
 * Switching to a session sets up its environment: the window moves to the checkout the session
 * is attached to (its worktree; else its pull request's or ticket's branch, in a worktree of its
 * own so the shared checkout's uncommitted work stays put), then that checkout is fetched and
 * fast-forwarded when nothing is in the way. One notice says what happened and can undo it.
 * Settings › Agents › "When switching sessions" turns it into a question, or off.
 */
import { Channel } from "@tauri-apps/api/core";
import type { AgentTask, SessionSwitchPolicy } from "@/bindings";
import { executeAction, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, nextRequestId } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { notifications, toolWindowService } from "@/workbench/contributions";
import { isOpenHere, switchCheckout } from "@/workbench/switchCheckout";
import {
  detectTicket,
  intendedCheckout,
  planWindow,
  pullDecision,
  ticketOfSession,
  turnRunning,
  type IntendedCheckout,
  type PullDecision,
  type WindowPlan,
} from "./sessionEnvironment";
import { retargetWindow } from "./retarget";
import { undoWorktreeMove } from "./sessions/workflowActions";
import { openTask, useAgents, whenTaskLoaded } from "./store";
import { ARRIVE_ACTION, worksElsewhere, type SessionArrival } from "./sessionArrival";
import { moveWindowTo } from "./workItemSwitch";
import { setPreviousItem } from "./workItemState";

const NOTICE_KEY = "agents.sessionEnvironment";
const MOVE_WAIT_MS = 10_000;

/** Sessions this module is moving itself, which the follower leaves alone. */
const selfMoving = new Set<string>();
/** Bumped by every switch, so a switch still waiting for a turn to end gives way to a newer one. */
let generation = 0;

export function sessionSwitchPolicy(): SessionSwitchPolicy {
  const value = (useProject.getState().settings?.agents as { sessionSwitch?: SessionSwitchPolicy } | undefined)
    ?.sessionSwitch;
  return value === "ask" || value === "off" ? value : "switch";
}

const taskOf = (id: string) => useAgents.getState().tasks.get(id);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Files the session's ticket under the key its title or branch names, when it has none yet. */
export async function adoptDetectedTicket(task: AgentTask): Promise<void> {
  const found = detectTicket(task);
  if (!found) return;
  // Quietly: a guess the user didn't ask for doesn't report its own failure.
  const patch = found.tag ? { ticketKey: found.key, tag: found.tag } : { ticketKey: found.key };
  await call(commands.agentSetWorkflow(task.id, patch)).catch(() => undefined);
}

/** The source branch of the session's Azure DevOps pull request, when it has one. */
async function prSourceBranch(task: AgentTask): Promise<string | null> {
  const pr = task.workflow?.pr;
  const id = pr ? Number(pr.id) : NaN;
  if (!pr || pr.provider !== "azureDevOps" || !Number.isInteger(id)) return null;
  try {
    return (await call(commands.adoPrGet(null, id))).pr.sourceBranch || null;
  } catch {
    return null;
  }
}

async function resolveIntended(task: AgentTask): Promise<IntendedCheckout | null> {
  if (task.isolation === "worktree") return intendedCheckout(task);
  const prBranch = await prSourceBranch(task);
  const quick = intendedCheckout(task, { prBranch });
  if (quick || !ticketOfSession(task)) return quick;
  const branches = await call(commands.vcsBranches(null)).catch(() => []);
  return intendedCheckout(task, { prBranch, branches });
}

function shownRoots(): string[] {
  const project = useProject.getState().project;
  return project ? [project.root, ...(project.workspace?.projects ?? [])] : [];
}

async function fetchAll(repo: string): Promise<void> {
  const channel = new Channel<string>(() => undefined);
  await call(commands.vcsRemote(repo, nextRequestId(), { op: "fetch" }, channel, null)).catch(() => undefined);
}

/** Resolves once the session `id` is out of a turn, or with false when a newer switch took over. */
function whenTurnEnds(id: string, gen: number): Promise<boolean> {
  const idle = () => {
    const t = taskOf(id);
    return !t || !turnRunning(t);
  };
  if (idle()) return Promise.resolve(gen === generation);
  return new Promise((resolve) => {
    const stop = useAgents.subscribe(() => {
      if (gen !== generation) {
        stop();
        resolve(false);
      } else if (idle()) {
        stop();
        resolve(true);
      }
    });
  });
}

/** Resolves with the session's new folder once its task event says it moved, else null after a while. */
function whenMoved(id: string, from: string): Promise<string | null> {
  const moved = () => {
    const t = taskOf(id);
    return t && t.cwd !== from && t.isolation === "worktree" ? t.cwd : null;
  };
  const now = moved();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop();
      resolve(moved());
    }, MOVE_WAIT_MS);
    const stop = useAgents.subscribe(() => {
      const cwd = moved();
      if (!cwd) return;
      clearTimeout(timer);
      stop();
      resolve(cwd);
    });
  });
}

/** What a switch did, for its notice and its Undo. */
interface Outcome {
  branch: string | null;
  worktree: boolean;
  createdWorktree: boolean;
  movedSession: boolean;
  previousRoot: string | null;
  pull: PullDecision | null;
  pulled: number;
}

async function pullIfSafe(
  task: string,
  repo: string,
  fetched: boolean,
): Promise<{ decision: PullDecision; pulled: number }> {
  if (!fetched) await fetchAll(repo);
  const info = await call(commands.vcsBranchInfo(repo)).catch(() => null);
  const uncommitted = await call(commands.vcsStatus())
    .then((s) => s.length)
    .catch(() => 0);
  const t = taskOf(task);
  // The agent edits only its own checkout; a turn elsewhere doesn't touch this one.
  const busyHere = !!t && turnRunning(t) && isOpenHere(t.cwd);
  const decision = pullDecision(info, uncommitted, busyHere);
  if (decision.kind !== "pull") return { decision, pulled: 0 };
  const channel = new Channel<string>(() => undefined);
  try {
    await call(
      commands.vcsRemote(
        repo,
        nextRequestId(),
        { op: "pull", rebase: false, expectedBranch: info?.head ?? null },
        channel,
        null,
      ),
    );
    return { decision, pulled: decision.commits };
  } catch (e) {
    notifications().notify({
      level: "warning",
      group: "vcs",
      title: tx("Couldn't pull the session's branch"),
      body: message(e),
    });
    return { decision: { kind: "localChanges", commits: decision.commits }, pulled: 0 };
  }
}

function commitsText(n: number): string {
  return n === 1 ? tx("pulled 1 commit") : tx`pulled ${n} commits`;
}

function noticeTitle(o: Outcome): string {
  const key = o.branch ?? tx("the session's checkout");
  const parts = [o.worktree ? tx`Switched to ${key} (worktree)` : tx`Switched to ${key}`];
  if (o.pulled > 0) parts.push(commitsText(o.pulled));
  return parts.join(" · ");
}

function behindText(d: PullDecision): string | null {
  switch (d.kind) {
    case "localChanges":
      return d.commits === 1
        ? tx("1 commit to pull; not pulled because of local changes")
        : tx`${d.commits} commits to pull; not pulled because of local changes`;
    case "diverged":
      return tx`${d.commits} commits to pull; the branch has local commits too`;
    case "busy":
      return tx`${d.commits} commits to pull once the agent's turn ends`;
    default:
      return null;
  }
}

async function undo(task: string, o: Outcome): Promise<void> {
  if (o.movedSession) await undoWorktreeMove(task, null);
  if (o.previousRoot && !isOpenHere(o.previousRoot)) await switchCheckout(o.previousRoot);
}

function showNotice(task: string, o: Outcome, repo: string | null) {
  const behind = o.pull ? behindText(o.pull) : null;
  const switched = o.previousRoot !== null || o.movedSession;
  if (!switched && o.pulled === 0 && !behind) return;
  const actions: Array<{ label: string; run: () => void }> = [];
  if (behind && repo) {
    actions.push({ label: tx("Pull"), run: () => void executeAction("vcs.pull", repo) });
    actions.push({ label: tx("Show changes"), run: () => toolWindowService().show("commit", true) });
  }
  if (switched) actions.push({ label: tx("Undo"), run: () => void undo(task, o) });
  notifications().notify({
    level: "info",
    group: "vcs",
    key: NOTICE_KEY,
    title: switched
      ? noticeTitle(o)
      : o.pulled > 0
        ? tx`${o.branch ?? ""} · ${commitsText(o.pulled)}`
        : (o.branch ?? ""),
    body: behind ?? undefined,
    actions,
    system: false,
  });
}

/**
 * Carries out `plan` for session `id`; returns the checkout this window shows for it afterwards,
 * `there` when the frame swapped to the checkout's own window (which settles the rest there),
 * or null when nothing moved.
 */
async function carryOut(
  id: string,
  plan: WindowPlan,
  intended: IntendedCheckout,
  gen: number,
  o: Outcome,
): Promise<{ repo: string | null; fetched: boolean } | "there" | null> {
  if (plan.kind === "stay") return { repo: plan.path, fetched: false };
  const before = useProject.getState().project?.root ?? null;
  if (plan.kind === "show") {
    const shown = await moveWindowTo({ id }, plan.path, plan.branch ?? undefined, { pull: true });
    if (shown !== "here") return shown || null;
    o.previousRoot = before;
    return { repo: plan.path, fetched: false };
  }
  // Moving the session needs its agent between turns; the window waits with it.
  const task = taskOf(id);
  if (task && turnRunning(task)) {
    notifications().notify({
      level: "info",
      group: "vcs",
      key: NOTICE_KEY,
      title: tx`Switching to ${plan.branch} when the agent's turn ends`,
      system: false,
    });
    if (!(await whenTurnEnds(id, gen))) return null;
  }
  const from = taskOf(id)?.cwd;
  if (!from || gen !== generation) return null;
  if (before) await fetchAll(before);
  selfMoving.add(id);
  try {
    const moved = await call(commands.agentMoveToBranchWorktree(id, plan.branch, plan.folder));
    o.movedSession = true;
    o.createdWorktree = !moved.reused;
    const cwd = (await whenMoved(id, from)) ?? moved.cwd;
    const shown = await moveWindowTo({ id }, cwd, intended.kind === "branch" ? intended.branch : undefined, {
      pull: true,
      fetched: true,
      moved: { from: before, created: !moved.reused },
    });
    if (shown !== "here") return shown || null;
    o.previousRoot = before;
    return { repo: cwd, fetched: true };
  } catch (e) {
    notifications().notify({
      level: "error",
      group: "vcs",
      title: tx`Couldn't set up a worktree for ${plan.branch}`,
      body: message(e),
    });
    return null;
  } finally {
    selfMoving.delete(id);
  }
}

export interface SwitchOptions {
  /** Overrides the setting: `switch` after the user said yes to Ask. */
  policy?: SessionSwitchPolicy;
}

/**
 * Shows session `id` and sets up its environment, as the setting says: moves the window to the
 * session's checkout (creating a worktree for its branch when it has none), then pulls it when
 * that is safe. Never touches uncommitted changes; a session in a turn is moved once it ends.
 */
export async function switchToSession(id: string, options: SwitchOptions = {}): Promise<void> {
  const task = taskOf(id);
  if (!task) return void openTask(id);
  const gen = ++generation;
  const policy = options.policy ?? sessionSwitchPolicy();
  // A session is always shown where its changes happen. One that works in another checkout
  // opens in that checkout's own window, which the frame swaps to, whatever the setting says
  // (it decides what else a switch sets up); this window keeps the chat it shows.
  if (worksElsewhere(task)) {
    void adoptDetectedTicket(task);
    const shown = await moveWindowTo({ id }, task.cwd, task.branch ?? undefined, { pull: policy === "switch" });
    if (!shown && gen === generation) openTask(id, { here: true });
    return;
  }
  const agents = useAgents.getState();
  const chatBefore = agents.sessionLocation === "toolWindow" ? agents.docked : null;
  openTask(id);
  void adoptDetectedTicket(task);
  if (policy === "off") return;
  const intended = await resolveIntended(task);
  if (!intended || gen !== generation) return;
  const worktrees = intended.kind === "branch" ? await call(commands.vcsWorktrees(null)).catch(() => []) : [];
  const plan = planWindow(intended, { shown: shownRoots(), worktrees, ticketKey: ticketOfSession(task) });
  const branch = intended.branch;
  if (plan.kind !== "stay" && policy === "ask") {
    notifications().notify({
      level: "info",
      group: "vcs",
      key: NOTICE_KEY,
      title: branch ? tx`Switch the window to ${branch}?` : tx("Switch the window to the session's worktree?"),
      body: tx("The session works there; the window shows another checkout."),
      actions: [{ label: tx("Switch"), run: () => void switchToSession(id, { policy: "switch" }) }],
      system: false,
    });
    return;
  }
  const outcome: Outcome = {
    branch,
    worktree: plan.kind === "moveSession" || intended.kind === "worktree",
    createdWorktree: false,
    movedSession: false,
    previousRoot: null,
    pull: null,
    pulled: 0,
  };
  const at = await carryOut(id, plan, intended, gen, outcome);
  if (at === "there") {
    // The session moved on with the frame: this window shows its own chat again.
    if (chatBefore && chatBefore !== id && useAgents.getState().docked === id)
      openTask(chatBefore, { focus: false, here: true });
    return;
  }
  if (!at || gen !== generation) return;
  openTask(id);
  if (at.repo) {
    const { decision, pulled } = await pullIfSafe(id, at.repo, at.fetched);
    outcome.pull = decision;
    outcome.pulled = pulled;
  }
  showNotice(id, outcome, at.repo);
}

/**
 * This window is a checkout the frame is about to show for a session (`ARRIVE_ACTION`): the
 * session opens here before the swap, so the frame lands on it. Bringing the checkout up to
 * date, and the notice of what happened on the way, follow once it is on screen.
 */
export async function arriveAtSession(arrival: SessionArrival): Promise<void> {
  if (!taskOf(arrival.task)) await whenTaskLoaded(arrival.task);
  if (arrival.previous) setPreviousItem(arrival.previous);
  openTask(arrival.task);
  const task = taskOf(arrival.task);
  const root = useProject.getState().project?.root ?? null;
  if (!task || !root) return;
  void adoptDetectedTicket(task);
  if (!arrival.pull && !arrival.moved) return;
  const gen = ++generation;
  const outcome: Outcome = {
    branch: task.branch ?? null,
    worktree: true,
    createdWorktree: arrival.moved?.created ?? false,
    movedSession: !!arrival.moved,
    previousRoot: arrival.moved?.from ?? null,
    pull: null,
    pulled: 0,
  };
  // Not awaited: the frame shows this window as soon as the session is open.
  void (async () => {
    if (arrival.pull) {
      const { decision, pulled } = await pullIfSafe(arrival.task, root, arrival.fetched ?? false);
      outcome.pull = decision;
      outcome.pulled = pulled;
    }
    if (gen === generation) showNotice(arrival.task, outcome, root);
  })();
}

function sessionArrival(arg: unknown): SessionArrival | null {
  if (typeof arg === "string") return { task: arg };
  const a = arg as Partial<SessionArrival> | null;
  return a && typeof a === "object" && typeof a.task === "string" ? (a as SessionArrival) : null;
}

/**
 * The window follows the session the user looks at: when the docked session moves to a worktree
 * of its own (`move_to_worktree`, the worktree card), the window moves with it; a session out of
 * view moves on its own. Opening a session without a ticket files it under the one its title or
 * branch names, so the header shows it.
 */
export function followSessions(): () => void {
  const cwds = new Map<string, string>();
  let docked: string | null = null;
  return useAgents.subscribe((s) => {
    if (s.docked !== docked) {
      docked = s.docked;
      const t = docked ? s.tasks.get(docked) : undefined;
      if (t && detectTicket(t)) void adoptDetectedTicket(t);
    }
    for (const task of s.tasks.values()) {
      const before = cwds.get(task.id);
      cwds.set(task.id, task.cwd);
      if (before === undefined || before === task.cwd || task.id !== s.docked || selfMoving.has(task.id)) continue;
      void retargetWindow(task.id);
    }
  });
}

export const sessionEnvironmentActions: Action[] = [
  {
    id: "agents.switchToSession",
    title: "Switch to Session",
    description:
      "Shows the agent session and moves this window to its worktree or branch, pulling it when nothing is in the way.",
    category: "Agents",
    hidden: true,
    when: "projectOpen",
    run: ({ arg }) => {
      const id = typeof arg === "string" ? arg : (arg as { task?: unknown } | null)?.task;
      if (typeof id === "string") return switchToSession(id);
    },
  },
  {
    // Run in a checkout's window by the frame that is about to show it.
    id: ARRIVE_ACTION,
    title: "Show Session in Its Checkout",
    description: "Opens the agent session in this window, the checkout it works in, as the frame switches to it.",
    category: "Agents",
    hidden: true,
    when: "projectOpen",
    run: ({ arg }) => {
      const arrival = sessionArrival(arg);
      if (arrival) return arriveAtSession(arrival);
    },
  },
];
