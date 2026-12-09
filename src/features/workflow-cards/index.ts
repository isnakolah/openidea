/**
 * The per-stage cards of the ticket-to-PR workflow in the agent chat: plan, decision, checks,
 * pre-review findings, commits (whose Commit buttons make the planned ones), "PR completed" and
 * Back to Build. The agent posts and updates them with the `workflow_card` tool; the agents
 * feature draws them through the chat card renderers registered here.
 */
import { registerEditorContribution } from "@/editor/api";
import { executeAction, getAction, registerActions } from "@/platform/actions";
import {
  chatCardActionId,
  registerChatCardRenderer,
  TICKET_TRANSITION_ACTION,
  type ChatCardActionArgs,
  type TicketTransitionArgs,
} from "@/workbench/contributions";
import { BackToBuildCard } from "./BackToBuildCard";
import { ChecksCard } from "./ChecksCard";
import { readChoiceValue, recordCompletedChoice } from "./choices";
import { COMMIT_ACTION, COMMIT_AND_PUSH_ACTION, commitPlanned } from "./commitActions";
import { CommitsCard } from "./CommitsCard";
import { CompletedCard, CONFIRM_ACTION, MERGED_STEP, NOT_NOW_ACTION } from "./CompletedCard";
import { DecisionCard } from "./DecisionCard";
import { findingMarksExtension } from "./findingMarks";
import { FindingsCard } from "./FindingsCard";
import { PlanCard } from "./PlanCard";

/**
 * Confirm on a "PR completed" card: records the answer, and when the user kept "Move <KEY> to
 * Testing" ticked, runs the tracker's ticket transition if a feature registered one. The agent
 * is told the answer afterwards either way.
 */
export async function confirmCompleted(args: ChatCardActionArgs): Promise<void> {
  const choice = readChoiceValue(args.value);
  if (choice.moveTicket && choice.ticketKey && getAction(TICKET_TRANSITION_ACTION)) {
    const transition: TicketTransitionArgs = { task: args.task, ticketKey: choice.ticketKey, step: MERGED_STEP };
    await executeAction(TICKET_TRANSITION_ACTION, transition);
  }
  recordCompletedChoice(args.task, args.card.id, choice);
}

function cardArgs(arg: unknown): ChatCardActionArgs | null {
  const a = arg as Partial<ChatCardActionArgs> | undefined;
  return a && typeof a.task === "string" && a.card ? (a as ChatCardActionArgs) : null;
}

export function activate(): () => void {
  const off = [
    registerChatCardRenderer("plan", PlanCard),
    registerChatCardRenderer("decision", DecisionCard),
    registerChatCardRenderer("checks", ChecksCard),
    registerChatCardRenderer("findings", FindingsCard),
    registerChatCardRenderer("commits", CommitsCard),
    registerChatCardRenderer("completed", CompletedCard),
    registerChatCardRenderer("backToBuild", BackToBuildCard),
    registerEditorContribution({ id: "workflowCards.findingMarks", order: 60, extensions: findingMarksExtension }),
    registerActions([
      {
        id: chatCardActionId("commits", COMMIT_ACTION),
        title: "Make the Commits Card's Planned Commits",
        hidden: true,
        run: async (c) => {
          const args = cardArgs(c.arg);
          if (args) await commitPlanned(args, false);
        },
      },
      {
        id: chatCardActionId("commits", COMMIT_AND_PUSH_ACTION),
        title: "Make the Commits Card's Planned Commits and Push",
        hidden: true,
        run: async (c) => {
          const args = cardArgs(c.arg);
          if (args) await commitPlanned(args, true);
        },
      },
      {
        id: chatCardActionId("completed", CONFIRM_ACTION),
        title: "Confirm Completed Pull Request",
        hidden: true,
        run: async (c) => {
          const args = cardArgs(c.arg);
          if (args) await confirmCompleted(args);
        },
      },
      {
        id: chatCardActionId("completed", NOT_NOW_ACTION),
        title: "Not Now for Completed Pull Request",
        hidden: true,
        run: (c) => {
          const args = cardArgs(c.arg);
          if (args)
            recordCompletedChoice(args.task, args.card.id, { ...readChoiceValue(args.value), moveTicket: false });
        },
      },
    ]),
  ];
  return () => off.forEach((f) => f());
}
