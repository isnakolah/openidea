/**
 * The sessions' workflow cards for `AgentsService.sessionCards`: the editor tabs that show a card
 * (the pull request draft) read them, and stay in step with the agent's updates of the card.
 */
import type { AgentEntry, WorkflowCard, WorkflowCardKind } from "@/bindings";
import type { AgentFileEdit, SessionCards } from "@/workbench/contributions";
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

const editsOf = new WeakMap<AgentEntry[], Map<WorkflowCardKind, readonly AgentFileEdit[]>>();

/** The tools' file edits after the latest card of `kind`; the same array while the conversation is unchanged. */
export function editsAfterCard(task: string, kind: WorkflowCardKind): readonly AgentFileEdit[] | null {
  const entries = useAgents.getState().entries.get(task);
  if (!entries) return null;
  let byKind = editsOf.get(entries);
  if (!byKind) editsOf.set(entries, (byKind = new Map()));
  const known = byKind.get(kind);
  if (known) return known;
  const at = entries.findLastIndex((e) => e.type === "card" && e.card.kind === kind);
  const edits =
    at < 0
      ? []
      : entries
          .slice(at + 1)
          .flatMap((e) =>
            e.type === "tool"
              ? e.diffs.map((d) => ({ path: String(d.path), oldText: d.oldText ?? null, newText: d.newText ?? null }))
              : [],
          );
  byKind.set(kind, edits);
  return edits;
}
