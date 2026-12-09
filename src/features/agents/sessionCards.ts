/**
 * The sessions' workflow cards for `AgentsService.sessionCards`: the editor tabs that show a card
 * (the pull request draft) read them, and stay in step with the agent's updates of the card.
 */
import type { AgentEntry, WorkflowCard } from "@/bindings";
import type { SessionCards } from "@/workbench/contributions";
import { useAgents } from "./store";

const cardsOf = new WeakMap<AgentEntry[], WorkflowCard[]>();
const last = new Map<string, SessionCards>();

function cardsIn(entries: AgentEntry[]): WorkflowCard[] {
  let cards = cardsOf.get(entries);
  if (!cards) {
    cards = entries.flatMap((e) => (e.type === "card" ? [e.card] : []));
    cardsOf.set(entries, cards);
  }
  return cards;
}

const sameCards = (a: readonly WorkflowCard[], b: readonly WorkflowCard[]) =>
  a.length === b.length && a.every((c, i) => c === b[i]);

/** The same object while the task's cards, folder and ticket stay the same (for `useSyncExternalStore`). */
export function sessionCards(task: string): SessionCards | null {
  const state = useAgents.getState();
  const entries = state.entries.get(task);
  const info = state.tasks.get(task);
  if (!entries || !info) return null;
  const cards = cardsIn(entries);
  const cwd = info.cwd;
  const ticketKey = info.workflow?.ticketKey ?? null;
  const prev = last.get(task);
  if (prev && prev.cwd === cwd && prev.ticketKey === ticketKey && sameCards(prev.cards, cards)) return prev;
  const next = { cards, cwd, ticketKey };
  last.set(task, next);
  return next;
}

export function subscribeSessionCards(listener: () => void): () => void {
  return useAgents.subscribe((s, prev) => {
    if (s.entries !== prev.entries || s.tasks !== prev.tasks) listener();
  });
}
