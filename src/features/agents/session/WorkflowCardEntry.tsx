import type { WorkflowCard, WorkflowCardKind, WorkflowCardState } from "@/bindings";
import { executeAction, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { Button } from "@/ui";
import {
  chatCardActionId,
  notifications,
  useChatCardRenderers,
  type ChatCardActionArgs,
} from "@/workbench/contributions";
import clsx from "clsx";
import { createElement, useCallback } from "react";
import styles from "./WorkflowCard.module.css";

const KIND_TITLES: Record<WorkflowCardKind, string> = {
  ticket: "Ticket",
  worktree: "Worktree",
  plan: "Plan",
  decision: "Decision",
  checks: "Checks",
  findings: "Pre-review findings",
  commits: "Commits",
  prDraft: "Pull request draft",
  prStatus: "Pull request",
  reviewThread: "Review thread",
  completed: "Pull request completed",
  backToBuild: "Back to build",
  reviewSend: "Your review",
  suggestion: "Suggestion",
};

const STATE_TITLES: Record<WorkflowCardState, string> = {
  active: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};

/** What the agent is told when the user presses a card's button (in English: it is for the agent). */
export function cardActionMessage(card: WorkflowCard, label: string): string {
  return `Chose "${label}" on the ${card.kind} card "${card.title ?? card.id}" (id ${card.id}).`;
}

/**
 * Presses button `actionId` of `card`: runs its IDE action when a feature registered one, then
 * tells the agent which button the user chose. Only the card's own buttons run.
 */
export async function runCardAction(task: string, card: WorkflowCard, actionId: string): Promise<void> {
  const action = card.actions?.find((a) => a.id === actionId);
  if (!action) return;
  try {
    const id = chatCardActionId(card.kind, action.id);
    if (getAction(id)) {
      const args: ChatCardActionArgs = { task, card, action: action.id };
      await executeAction(id, args);
    }
    await call(
      commands.agentPrompt(task, { text: cardActionMessage(card, action.label), files: [], images: [] }, false),
    );
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't run the card's action"),
      body: e instanceof Error ? e.message : String(e),
    });
  }
}

/** The card a kind without a renderer shows: its title, its state and its buttons. */
export function PlainWorkflowCard({ card, runAction }: { card: WorkflowCard; runAction: (id: string) => void }) {
  const t = useTx();
  return (
    <div className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)} data-workflow-card={card.kind}>
      <div className={styles.head}>
        <span className={styles.title}>{card.title ?? t(KIND_TITLES[card.kind])}</span>
        <span className={styles.state}>{t(STATE_TITLES[card.state])}</span>
      </div>
      {card.state === "active" && !!card.actions?.length && (
        <div className={styles.actions}>
          {card.actions.map((a) => (
            <Button
              key={a.id}
              size="small"
              variant={a.primary ? "primary" : "secondary"}
              onClick={() => runAction(a.id)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A workflow card of the conversation, drawn by the renderer registered for its kind. */
export function WorkflowCardEntry({ task, cwd, card }: { task: string; cwd: string; card: WorkflowCard }) {
  const Renderer = useChatCardRenderers((s) => s.renderers.get(card.kind));
  const runAction = useCallback((id: string) => void runCardAction(task, card, id), [task, card]);
  // A registered component, not one made here: createElement keeps its state across renders.
  if (Renderer) return createElement(Renderer, { task, cwd, card, runAction });
  return <PlainWorkflowCard card={card} runAction={runAction} />;
}
