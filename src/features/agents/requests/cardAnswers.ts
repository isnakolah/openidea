/**
 * What the user answered on workflow cards. The conversation keeps it (pressing a card's button
 * tells the agent in a message naming the card), so an answer outlives a restart; what was asked
 * when it was given is kept here while the window is open.
 */
import type { AgentEntry, AgentTask, WorkflowCard } from "@/bindings";
import { tx } from "@/platform/i18n";
import { useChatCardRenderers, type ChatCardRequest } from "@/workbench/contributions";
import { create } from "zustand";
import { useAgents } from "../store";
import { KIND_TITLES } from "./cardTitles";

/** What the agent is told when the user presses a card's button (in English: it is for the agent). */
export function cardActionMessage(card: WorkflowCard, label: string, note?: string): string {
  const said = `Chose "${label}" on the ${card.kind} card "${card.title ?? card.id}" (id ${card.id})`;
  return note ? `${said}: ${note}.` : `${said}.`;
}

const ANSWER = /^Chose "([^\n]*?)" on the (\w+) card "([^\n]*)" \(id ([^\s)]+)\)[.:]/;

/** The answer a message of the user's carries, when pressing a card's button sent it. */
export function readCardMessage(text: string): { label: string; title: string; card: string } | null {
  const m = ANSWER.exec(text);
  return m ? { label: m[1]!, title: m[3]!, card: m[4]! } : null;
}

export interface CardAnswer {
  /** What the conversation shows: "Approve plan", "Not now". */
  label: string;
  /** The parts of the request it answered (`ChatCardRequest.parts`). */
  parts: readonly string[];
  /** The IDE did something for it that asking again wouldn't undo. */
  final: boolean;
}

export const cardKey = (task: string, card: string) => `${task}\u0000${card}`;

interface Answers {
  answers: ReadonlyMap<string, CardAnswer>;
  /** Cards asked again: their earlier answer, or their age, no longer counts. */
  reopened: ReadonlySet<string>;
  /** Cards whose button runs its IDE action now. */
  busy: ReadonlySet<string>;
}

export const useCardAnswers = create<Answers>(() => ({
  answers: new Map(),
  reopened: new Set(),
  busy: new Set(),
}));

const without = <V>(set: ReadonlySet<V>, value: V): ReadonlySet<V> => {
  if (!set.has(value)) return set;
  const next = new Set(set);
  next.delete(value);
  return next;
};

export function setCardBusy(key: string, busy: boolean) {
  useCardAnswers.setState((s) => ({
    busy: busy ? new Set(s.busy).add(key) : without(s.busy, key),
  }));
}

export function recordCardAnswer(key: string, answer: CardAnswer) {
  useCardAnswers.setState((s) => ({
    answers: new Map(s.answers).set(key, answer),
    reopened: without(s.reopened, key),
  }));
}

export function reopenCard(key: string) {
  useCardAnswers.setState((s) => {
    const answers = new Map(s.answers);
    answers.delete(key);
    return { answers, reopened: new Set(s.reopened).add(key) };
  });
}

/** Whether `card` waits for the user, whatever was answered. */
export function cardRequest(card: WorkflowCard, task: string, ticketKey: string | null): ChatCardRequest | null {
  const asks = useChatCardRenderers.getState().asks.get(card.kind);
  const own = asks?.asks(card, { task, ticketKey });
  if (own) return own;
  // A card that only reports still asks when the agent gave it buttons.
  const actions = card.state === "active" ? (card.actions ?? []).filter((a) => !asks?.own.includes(a.id)) : [];
  if (!actions.length) return null;
  return {
    title: card.title ?? tx(KIND_TITLES[card.kind]),
    parts: [actions.map((a) => a.id).join("\n")],
  };
}

interface Said {
  label: string;
  sentMs: number | null;
}
/** What the conversation says about its cards: the last answer to each, and the messages typed since. */
interface Spoken {
  length: number;
  answers: Map<string, Said>;
  /** Where each message the user typed is, and when it was sent. */
  typed: { at: number; sentMs: number | null }[];
  at: Map<string, number>;
}
const spokenOf = new WeakMap<readonly AgentEntry[], Spoken>();

function spoken(entries: readonly AgentEntry[]): Spoken {
  const known = spokenOf.get(entries);
  if (known?.length === entries.length) return known;
  const now: Spoken = {
    length: entries.length,
    answers: new Map(),
    typed: [],
    at: new Map(),
  };
  entries.forEach((e, at) => {
    if (e.type === "card") now.at.set(e.card.id, at);
    if (e.type !== "user" || e.recovery) return;
    const said = readCardMessage(e.text);
    if (said)
      now.answers.set(said.card, {
        label: said.label,
        sentMs: e.sentMs ?? null,
      });
    else now.typed.push({ at, sentMs: e.sentMs ?? null });
  });
  spokenOf.set(entries, now);
  return now;
}

/** Messages typed after a card before its question counts as passed over. */
export const PASSED_AFTER = 2;

/**
 * Whether the conversation moved on from a card nobody answered: the user typed
 * {@link PASSED_AFTER} messages since the agent last posted it. Opening an old chat then doesn't
 * ask what was settled long ago; the card's line in the conversation still can.
 */
export function passedOver(card: WorkflowCard, entries: readonly AgentEntry[]): boolean {
  const { typed, at } = spoken(entries);
  const posted = at.get(card.id) ?? -1;
  const since = typed.filter((m) => (card.updatedMs && m.sentMs ? m.sentMs > card.updatedMs : m.at > posted)).length;
  return since >= PASSED_AFTER;
}

export interface CardState {
  request: ChatCardRequest | null;
  /** It waits above the message box. */
  open: boolean;
  answer: string | null;
  /** It can be asked again. */
  changeable: boolean;
}

type TaskFacts = Pick<AgentTask, "id" | "queue"> & {
  ticketKey?: string | null;
};

/** Where a card's question stands. */
export function cardState(card: WorkflowCard, task: TaskFacts, entries: readonly AgentEntry[]): CardState {
  const key = cardKey(task.id, card.id);
  const { answers, reopened, busy } = useCardAnswers.getState();
  const request = cardRequest(card, task.id, task.ticketKey ?? null);
  const given = answers.get(key);
  const said = spoken(entries).answers.get(card.id);
  if (given) {
    // An update that asks something the answer didn't cover asks again.
    const covered = !request || request.parts.every((p) => given.parts.includes(p));
    if (covered)
      return {
        request,
        open: false,
        answer: given.label,
        changeable: !!request && !given.final,
      };
  } else if (said && !reopened.has(key)) {
    const updated = card.updatedMs && said.sentMs && card.updatedMs > said.sentMs;
    if (!request || !updated) return { request, open: false, answer: said.label, changeable: false };
  }
  if (!request) return { request, open: false, answer: null, changeable: false };
  if (reopened.has(key) || busy.has(key)) return { request, open: true, answer: null, changeable: false };
  if (task.queue.some((q) => readCardMessage(q.prompt.text)?.card === card.id))
    return { request, open: false, answer: null, changeable: false };
  const passed = passedOver(card, entries);
  return { request, open: !passed, answer: null, changeable: passed };
}

/** {@link cardState} as it changes, for the card's line in the conversation. */
export function useCardState(card: WorkflowCard, taskId: string): CardState | null {
  const task = useAgents((s) => s.tasks.get(taskId));
  const entries = useAgents((s) => s.entries.get(taskId));
  useChatCardRenderers((s) => s.asks);
  useCardAnswers();
  if (!task || !entries) return null;
  return cardState(
    card,
    {
      id: taskId,
      queue: task.queue ?? [],
      ticketKey: task.workflow?.ticketKey,
    },
    entries,
  );
}
