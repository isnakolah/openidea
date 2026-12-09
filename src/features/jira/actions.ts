/**
 * The Jira feature's actions. Each write to Jira runs only from a user's click on a card button:
 * Start task (`workflow.card.ticket.start`) and the "PR completed" card's Confirm, through
 * `workflow.ticket.transition`.
 */
import type { TaskWorkflowPatch } from "@/bindings";
import { executeAction, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import {
  maybeEditorService,
  notifications,
  TICKET_TRANSITION_ACTION,
  type ChatCardActionArgs,
  type TicketTransitionArgs,
} from "@/workbench/contributions";
import { promptInput } from "@/workbench/inputDialogs";
import { browseUrl } from "./site";
import { ticketInput } from "./ticket/ticketModel";
import { isIssueKey, OPEN_TICKET_ACTION, startStage, transitionTarget, type StartValue } from "./ticket/ticketData";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function promptTicketKey(): Promise<string | null> {
  return promptInput({
    title: "Open Jira Ticket",
    label: "Issue key:",
    placeholder: "CRT-123",
    okLabel: "Open",
    validate: (v) => (isIssueKey(v.trim().toUpperCase()) ? null : tx("Enter an issue key, such as CRT-123")),
  });
}

/** Moves `ticketKey` to the status workflow step `step` names; says what happened. Returns whether it is there now. */
export async function transitionTicket({ ticketKey, step }: TicketTransitionArgs): Promise<boolean> {
  const key = ticketKey.trim().toUpperCase();
  const target = transitionTarget(useProjectWorkflow.getState().workflow?.jira?.transitions, step);
  if (!isIssueKey(key) || !target) {
    notifications().notify({
      level: "error",
      title: tx`Couldn't move ${key}`,
      body: tx`No status is set for "${step}"`,
    });
    return false;
  }
  try {
    const outcome = await call(commands.jiraTransition(null, key, target));
    notifications().notify({
      level: "info",
      title: outcome.moved ? tx`Moved ${key} to ${outcome.status}` : tx`${key} is already in ${outcome.status}`,
    });
    return true;
  } catch (e) {
    notifications().notify({ level: "error", title: tx`Couldn't move ${key} to ${target}`, body: message(e) });
    return false;
  }
}

function startValue(v: unknown): StartValue | null {
  if (!isObject(v) || typeof v.key !== "string" || !isIssueKey(v.key)) return null;
  return {
    key: v.key,
    summary: typeof v.summary === "string" ? v.summary : "",
    issueType: typeof v.issueType === "string" ? v.issueType : null,
    mode: v.mode === "pair" || v.mode === "solo" ? v.mode : "guided",
    worktree: v.worktree === true,
    transition: v.transition === true,
  };
}

/** Start task: moves the ticket, makes the worktree and places the session, each only when chosen. */
export async function startTask(args: ChatCardActionArgs): Promise<void> {
  const value = startValue(args.value);
  if (!value) return;
  if (value.transition) {
    await transitionTicket({ task: args.task, ticketKey: value.key, step: "start" });
  }
  if (value.worktree) {
    await executeAction("agents.moveSessionToWorktree", {
      task: args.task,
      key: value.key,
      summary: value.summary,
      issueType: value.issueType,
    });
  }
  const stage = startStage(useProjectWorkflow.getState().workflow?.stages);
  const patch: TaskWorkflowPatch = { ticketKey: value.key, tag: "task", ...(stage ? { stage } : {}) };
  try {
    await call(commands.agentSetWorkflow(args.task, patch));
  } catch (e) {
    notifications().notify({ level: "error", title: tx("Couldn't change the session's workflow"), body: message(e) });
  }
}

export const jiraActions: Action[] = [
  {
    id: "workflow.card.ticket.start",
    title: "Start Task from Ticket",
    category: "Jira",
    hidden: true,
    run: async ({ arg }) => {
      if (isObject(arg) && typeof arg.task === "string" && isObject(arg.card))
        await startTask(arg as unknown as ChatCardActionArgs);
    },
  },
  {
    id: TICKET_TRANSITION_ACTION,
    title: "Move Ticket in Jira",
    category: "Jira",
    hidden: true,
    run: async ({ arg }) => {
      if (!isObject(arg) || typeof arg.ticketKey !== "string" || typeof arg.step !== "string") return;
      await transitionTicket({ task: String(arg.task ?? ""), ticketKey: arg.ticketKey, step: arg.step });
    },
  },
  {
    // `{ key, url }` from the ticket card, the Sessions popup and Jira key links: the ticket tab.
    id: OPEN_TICKET_ACTION,
    title: "Open Jira Ticket",
    category: "Jira",
    hidden: true,
    run: async ({ arg }) => {
      if (!isObject(arg)) return;
      const key = typeof arg.key === "string" ? arg.key.trim().toUpperCase() : null;
      const editors = maybeEditorService();
      if (key && isIssueKey(key) && editors) {
        await editors.openInput(ticketInput(key), { focus: true });
        return;
      }
      const url = typeof arg.url === "string" ? arg.url : key ? browseUrl(key) : null;
      if (url) await openExternalUrl(url);
    },
  },
  {
    id: "jira.ticket.openByKey",
    title: "Open Jira Ticket…",
    description: "Opens a Jira issue in a ticket tab of the editor, by its key",
    category: "Jira",
    icon: "issue-open",
    keywords: ["jira", "ticket", "issue", "story"],
    when: "projectOpen",
    run: async ({ arg }) => {
      const given = typeof arg === "string" ? arg : await promptTicketKey();
      const key = given?.trim().toUpperCase();
      if (key && isIssueKey(key)) await maybeEditorService()?.openInput(ticketInput(key), { focus: true });
    },
  },
];
