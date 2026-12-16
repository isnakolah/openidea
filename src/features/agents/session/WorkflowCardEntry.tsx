import type { WorkflowCard, WorkflowCardState } from "@/bindings";
import { executeActionOrThrow, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { ChatCardFrame } from "@/workbench/ChatCard";
import {
  chatCardActionId,
  notifications,
  useChatCardRenderers,
  type ChatCardActionArgs,
  type ChatCardChoice,
  type ChatCardProps,
  type ChatCardRequestState,
} from "@/workbench/contributions";
import { createElement, useCallback } from "react";
import {
  cardActionMessage,
  cardKey,
  cardRequest,
  recordCardAnswer,
  reopenCard,
  setCardBusy,
  useCardAnswers,
  useCardState,
} from "../requests/cardAnswers";
import { KIND_TITLES } from "../requests/cardTitles";
import { showRequest } from "../requests/dockState";
import { cardRequestId } from "../requests/requests";
import { useAgents } from "../store";
import type { RowTask } from "./shared";

const STATE_TITLES: Record<WorkflowCardState, string> = {
  active: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};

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
  const key = cardKey(task, card.id);
  if (useCardAnswers.getState().busy.has(key)) return;
  const ticketKey = useAgents.getState().tasks.get(task)?.workflow?.ticketKey ?? null;
  const parts = cardRequest(card, task, ticketKey)?.parts ?? [];
  setCardBusy(key, true);
  try {
    const id = chatCardActionId(card.kind, actionId);
    const acts = !!getAction(id);
    if (acts) {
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
    recordCardAnswer(key, { label, parts, final: acts });
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't run the card's action"),
      body: e instanceof Error ? e.message : String(e),
    });
  } finally {
    setCardBusy(key, false);
  }
}

/** The card of a kind without a renderer: its title, its state and the agent's buttons. */
function PlainWorkflowCard(props: CardProps) {
  const t = useTx();
  const { card } = props;
  return (
    <ChatCardFrame
      props={props}
      title={card.title ?? t(KIND_TITLES[card.kind])}
      figure={t(STATE_TITLES[card.state])}
      tone={card.state === "done" ? "good" : "none"}
    />
  );
}

type CardProps = Omit<ChatCardProps, "fallback">;

function RenderedCard(props: CardProps) {
  const Renderer = useChatCardRenderers((s) => s.renderers.get(props.card.kind));
  // A registered component, not one made here: createElement keeps its state across renders.
  return createElement(Renderer ?? PlainWorkflowCard, {
    ...props,
    fallback: <PlainWorkflowCard {...props} />,
  });
}

type CardTask = Pick<RowTask, "id" | "cwd" | "ticketKey">;

function useCardProps(task: CardTask, card: WorkflowCard): CardProps {
  const { id, cwd, ticketKey } = task;
  const runAction = useCallback(
    (action: string, choice?: ChatCardChoice) => void runCardAction(id, card, action, choice),
    [id, card],
  );
  return { task: id, cwd, card, ticketKey, runAction };
}

/** A workflow card's line in the conversation; what it asks waits above the message box. */
export function WorkflowCardEntry({ task, card }: { task: CardTask; card: WorkflowCard }) {
  const props = useCardProps(task, card);
  const state = useCardState(card, task.id);
  const show = () => showRequest(task.id, cardRequestId(card.id));
  const request: ChatCardRequestState = {
    state: state?.open ? "open" : "none",
    answer: state?.answer ?? null,
    show,
    ask: state?.changeable
      ? () => {
          reopenCard(cardKey(task.id, card.id));
          show();
        }
      : undefined,
  };
  return <RenderedCard {...props} surface="chat" request={request} />;
}

/** The same card above the message box, where the user answers it. */
export function WorkflowCardRequest({ task, card }: { task: CardTask; card: WorkflowCard }) {
  const t = useTx();
  const props = useCardProps(task, card);
  const dismiss = () => {
    const parts = cardRequest(card, task.id, task.ticketKey ?? null)?.parts ?? [];
    recordCardAnswer(cardKey(task.id, card.id), {
      label: t("Not now"),
      parts,
      final: false,
    });
  };
  return <RenderedCard {...props} surface="dock" dismiss={dismiss} />;
}
