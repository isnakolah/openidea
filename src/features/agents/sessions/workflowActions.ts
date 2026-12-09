/**
 * Actions that change a session's place in the workflow (its tag and its ticket), and the
 * buttons of the agent's `suggestion` card ("Group it under CRT-n as Research?", "Move to a
 * worktree for CRT-n?"). Each one changes something only when the user clicks it.
 */
import type { SessionTag, WorkflowCard } from "@/bindings";
import { executeAction, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { notifications, type ChatCardActionArgs } from "@/workbench/contributions";
import { promptInput } from "@/workbench/inputDialogs";
import { retargetWindow, windowShows } from "../retarget";
import { useAgents } from "../store";
import {
  branchTicket,
  SESSION_TAGS,
  setSessionTag,
  setSessionTicket,
  setWorkflow,
  ticketKeyOf,
  ticketOf,
} from "./workflowModel";

/** `agents.setSessionTag`: `{ task, tag }`, `tag` null for No tag. */
export interface SetTagArgs {
  task: string;
  tag: SessionTag | null;
}

/** `agents.groupUnderTicket`: `{ task, key }`; `key` null takes the session out of its ticket, left out asks for one. */
export interface GroupUnderTicketArgs {
  task: string;
  key?: string | null;
}

/**
 * `agents.moveSessionToWorktree`: `{ task, key }`; Start task also passes the ticket's `summary`
 * and `issueType`, which name the branch (else they are read from Jira, else the session's title).
 */
export interface MoveToWorktreeArgs {
  task: string;
  key: string | null;
  summary?: string | null;
  issueType?: string | null;
}

const isObject = (arg: unknown): arg is Record<string, unknown> => typeof arg === "object" && arg !== null;

function taskArg(arg: unknown): string | null {
  if (typeof arg === "string") return arg;
  if (isObject(arg) && typeof arg.task === "string") return arg.task;
  return useAgents.getState().docked;
}

/** Asks for a ticket key, offering the session's current one, else the one its branch names. */
export async function askTicketKey(task: string): Promise<string | null> {
  const t = useAgents.getState().tasks.get(task);
  const key = await promptInput({
    title: "Group under Ticket",
    label: "Ticket",
    initial: ticketOf(t) ?? branchTicket(t) ?? "",
    placeholder: "CRT-123",
    okLabel: "Group",
    validate: (value) => (ticketKeyOf(value) ? null : tx("Type a key such as CRT-123")),
  });
  return ticketKeyOf(key);
}

/** Resolves once the store shows `task` in a worktree (its task event arrived), or after a few seconds. */
function whenInWorktree(task: string): Promise<void> {
  const ready = () => useAgents.getState().tasks.get(task)?.isolation === "worktree";
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop();
      resolve();
    }, 5_000);
    const stop = useAgents.subscribe(() => {
      if (!ready()) return;
      clearTimeout(timer);
      stop();
      resolve();
    });
  });
}

/**
 * Moves a session that runs in the project's own checkout into the worktree of ticket `key`
 * (`<Repo>.worktrees/<KEY>` on `<type>/<KEY>-<desc>`, by the workflow's rule; an existing one is
 * reused), posts the worktree card, and shows the worktree in this window. A session that
 * already has a worktree is only shown there. Returns whether the session moved.
 */
export async function moveSessionToWorktree({ task, key, summary, issueType }: MoveToWorktreeArgs): Promise<boolean> {
  const t = useAgents.getState().tasks.get(task);
  if (!t) return false;
  if (t.isolation === "worktree") {
    await retargetWindow(task);
    return false;
  }
  const ticket = ticketKeyOf(key);
  if (!ticket) {
    notifications().notify({ level: "info", title: tx("Group the session under a ticket first") });
    return false;
  }
  let name = summary ?? null;
  let type = issueType ?? null;
  if (!name) {
    try {
      const issue = await call(commands.jiraIssue(null, ticket));
      name = issue.summary;
      type = type ?? issue.type;
    } catch {
      name = t.title;
    }
  }
  try {
    await call(commands.agentMoveToTicketWorktree(task, ticket, name ?? "", type));
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx`Couldn't move the session to a worktree for ${ticket}`,
      body: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
  if (ticketOf(useAgents.getState().tasks.get(task)) !== ticket) await setSessionTicket(task, ticket);
  await whenInWorktree(task);
  await retargetWindow(task);
  return true;
}

/**
 * The worktree card's Undo: shows the main checkout in this window first when it shows the
 * worktree, then moves the session back; the worktree goes only when nothing changed in it.
 */
export async function undoWorktreeMove(task: string, key: string | null): Promise<void> {
  const t = useAgents.getState().tasks.get(task);
  if (!t || t.isolation !== "worktree") return;
  const root = t.projectRoot ?? useProject.getState().project?.root ?? null;
  if (root && windowShows(useProject.getState().project, t.cwd)) {
    await call(commands.agentPrepareSwitch()).catch(() => undefined);
    await executeAction("file.openProjectPath", { path: root, newWindow: false });
  }
  try {
    await call(commands.agentLeaveWorktree(task, key));
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't move the session back to the main checkout"),
      body: e instanceof Error ? e.message : String(e),
    });
  }
}

function cardArgs(arg: unknown): (ChatCardActionArgs & { data: Record<string, unknown> }) | null {
  if (!isObject(arg) || typeof arg.task !== "string" || !isObject(arg.card)) return null;
  const card = arg.card as unknown as WorkflowCard;
  return { task: arg.task, card, action: String(arg.action ?? ""), data: isObject(card.data) ? card.data : {} };
}

/** Whether a suggestion card is the "Move to a worktree?" one: a ticket without a tag to group under. */
export const isWorktreeSuggestion = (data: Record<string, unknown>) => !data.tag && typeof data.ticketKey === "string";

const tagOfData = (data: Record<string, unknown>): SessionTag | null =>
  SESSION_TAGS.find((t) => t === data.tag) ?? null;

export const workflowActions: Action[] = [
  {
    id: "agents.setSessionTag",
    title: "Tag Session",
    description: "Tags the agent session as a task, a review or research, or clears its tag.",
    category: "Agents",
    hidden: true,
    when: "workflowEnabled",
    run: async ({ arg }) => {
      const task = taskArg(arg);
      if (!task || !isObject(arg)) return;
      const tag = SESSION_TAGS.find((t) => t === arg.tag) ?? null;
      await setSessionTag(task, tag);
    },
  },
  {
    id: "agents.groupUnderTicket",
    title: "Group Session under Ticket…",
    description: "Groups the agent session under a ticket in Sessions, or takes it out of its ticket.",
    category: "Agents",
    icon: "folder",
    when: "workflowEnabled",
    keywords: ["agent", "session", "ticket", "jira", "group", "issue"],
    run: async ({ arg }) => {
      const task = taskArg(arg);
      if (!task) return;
      const given = isObject(arg) && "key" in arg ? arg.key : undefined;
      if (given === null) return void (await setSessionTicket(task, null));
      const key = typeof given === "string" ? ticketKeyOf(given) : await askTicketKey(task);
      if (key) await setSessionTicket(task, key);
    },
  },
  {
    id: "agents.moveSessionToWorktree",
    title: "Move Session to a Worktree…",
    description: "Moves the agent session onto a git worktree of its own for its ticket.",
    category: "Agents",
    icon: "branch",
    when: "workflowEnabled",
    keywords: ["agent", "session", "worktree", "ticket", "move"],
    run: async ({ arg }) => {
      const task = taskArg(arg);
      if (!task) return;
      const text = (k: string) => (isObject(arg) && typeof arg[k] === "string" ? (arg[k] as string) : null);
      await moveSessionToWorktree({
        task,
        key: text("key") ?? ticketOf(useAgents.getState().tasks.get(task)),
        summary: text("summary"),
        issueType: text("issueType"),
      });
    },
  },
  {
    // "Group it under CRT-n as Research?": the ticket and tag the card names.
    id: "workflow.card.suggestion.group",
    title: "Group Session as Suggested",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const args = cardArgs(arg);
      const key = args && ticketKeyOf(typeof args.data.ticketKey === "string" ? args.data.ticketKey : null);
      if (!args || !key) return;
      const tag = tagOfData(args.data);
      await setWorkflow(args.task, tag ? { ticketKey: key, tag } : { ticketKey: key });
    },
  },
  {
    // "Move to a worktree for CRT-n?": asked once; the click is the answer.
    id: "workflow.card.suggestion.moveToWorktree",
    title: "Move Session to a Worktree as Suggested",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const args = cardArgs(arg);
      if (!args) return;
      const key = ticketKeyOf(typeof args.data.ticketKey === "string" ? args.data.ticketKey : null);
      await setWorkflow(args.task, { worktreeSuggested: true });
      await executeAction("agents.moveSessionToWorktree", { task: args.task, key } satisfies MoveToWorktreeArgs);
    },
  },
  {
    id: "workflow.card.worktree.undo",
    title: "Undo Move to Worktree",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const args = cardArgs(arg);
      if (!args) return;
      const key = ticketKeyOf(typeof args.data.ticketKey === "string" ? args.data.ticketKey : null);
      await undoWorktreeMove(args.task, key);
    },
  },
  {
    id: "workflow.card.worktree.openWindow",
    title: "Open Session's Worktree in New Window",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const args = cardArgs(arg);
      const t = args && useAgents.getState().tasks.get(args.task);
      const path =
        t?.isolation === "worktree" ? t.cwd : args && typeof args.data.path === "string" ? args.data.path : null;
      if (path) await executeAction("file.openProjectPath", { path, newWindow: true });
    },
  },
  {
    id: "workflow.card.suggestion.dismiss",
    title: "Dismiss Suggestion",
    category: "Agents",
    hidden: true,
    run: async ({ arg }) => {
      const args = cardArgs(arg);
      // Dismissing the worktree move means it isn't asked again.
      if (args && isWorktreeSuggestion(args.data)) await setWorkflow(args.task, { worktreeSuggested: true });
    },
  },
];
