import type { WorkflowCard, WorkflowCardKind, WorkflowCardState } from "@/bindings";
import { executeActionOrThrow, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import {
  chatCardActionId,
  notifications,
  useChatCardRenderers,
  type ChatCardActionArgs,
  type ChatCardChoice,
} from "@/workbench/contributions";
import clsx from "clsx";
import { createElement, useCallback } from "react";
import { useAgents } from "../store";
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
  ticketEdit: "Ticket edit",
};

const STATE_TITLES: Record<WorkflowCardState, string> = {
  active: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};

/** What the agent is told when the user presses a card's button (in English: it is for the agent). */
export function cardActionMessage(card: WorkflowCard, label: string, note?: string): string {
  const said = `Chose "${label}" on the ${card.kind} card "${card.title ?? card.id}" (id ${card.id})`;
  return note ? `${said}: ${note}.` : `${said}.`;
}

/**
 * Presses button `actionId` of `card`: runs its IDE action when a feature registered one, then
 * tells the agent which button the user chose (with what the action reported it did), unless
 * the action cancelled (the user backed out of its confirmation) or failed. Only the card's own
 * buttons run, and the buttons its renderer draws from the card's data (`choice`).
 */
export async function runCardAction(
  task: string,
  card: WorkflowCard,
  actionId: string,
  choice?: ChatCardChoice,
): Promise<void> {
  const label = choice?.name ?? card.actions?.find((a) => a.id === actionId)?.label;
  if (label === undefined) return;
  let note = choice?.note;
  try {
    const id = chatCardActionId(card.kind, actionId);
    if (getAction(id)) {
      let cancelled = false;
      const cancel = () => void (cancelled = true);
      const report = (text: string) => void (note = text);
      const state = useAgents.getState();
      const cards = (state.entries.get(task) ?? []).flatMap((e) => (e.type === "card" ? [e.card] : []));
      const cwd = state.tasks.get(task)?.cwd;
      const args: ChatCardActionArgs = {
        task,
        card,
        action: actionId,
        value: choice?.value,
        cwd,
        cards,
        cancel,
        report,
      };
      await executeActionOrThrow(id, args);
      if (cancelled) return;
    }
    const text = cardActionMessage(card, label, note);
    await call(commands.agentPrompt(task, { text, files: [], images: [] }, false));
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
        <ChatCardUpdated updatedMs={card.updatedMs} />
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
export function WorkflowCardEntry({
  task,
  cwd,
  card,
  ticketKey,
}: {
  task: string;
  cwd: string;
  card: WorkflowCard;
  ticketKey?: string | null;
}) {
  const Renderer = useChatCardRenderers((s) => s.renderers.get(card.kind));
  const runAction = useCallback(
    (id: string, choice?: ChatCardChoice) => void runCardAction(task, card, id, choice),
    [task, card],
  );
  const plain = <PlainWorkflowCard card={card} runAction={runAction} />;
  // A registered component, not one made here: createElement keeps its state across renders.
  if (Renderer)
    return createElement(Renderer, {
      task,
      cwd,
      card,
      ticketKey,
      runAction,
      fallback: plain,
    });
  return plain;
}
