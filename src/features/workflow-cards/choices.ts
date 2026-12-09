import { create } from "zustand";

/**
 * What the user answered on a "PR completed" card: move the ticket on, or not now. Its Not now
 * and Confirm buttons pass it to their actions as the value.
 */
export interface CompletedChoice {
  moveTicket: boolean;
  ticketKey?: string;
}

const keyOf = (task: string, cardId: string) => `${task}\u0000${cardId}`;

/** The answers given on completed cards this session, by task and card id. */
export const useCompletedChoices = create<{ choices: ReadonlyMap<string, CompletedChoice> }>(() => ({
  choices: new Map(),
}));

export function recordCompletedChoice(task: string, cardId: string, choice: CompletedChoice): void {
  useCompletedChoices.setState((s) => ({ choices: new Map(s.choices).set(keyOf(task, cardId), choice) }));
}

export function useCompletedChoice(task: string, cardId: string): CompletedChoice | undefined {
  return useCompletedChoices((s) => s.choices.get(keyOf(task, cardId)));
}

export function readChoiceValue(v: unknown): CompletedChoice {
  if (typeof v !== "object" || v === null) return { moveTicket: false };
  const o = v as Record<string, unknown>;
  return {
    moveTicket: o.moveTicket === true,
    ticketKey: typeof o.ticketKey === "string" ? o.ticketKey : undefined,
  };
}
