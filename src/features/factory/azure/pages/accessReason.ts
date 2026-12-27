/** What an Access request is filled in with: the ticket of the task on the board, and the justification. */
import { useFactory } from "../../store";
import { ticketOf } from "../../shared/ticketSummary";
import { pimReason } from "../plans";

/** What `pim.reason` says when the settings say nothing. */
const DEFAULT_REASON = "{ticket} · {action}";

/** The Jira key of the task open or selected on the board, if it has one. */
export function useTicket(): string | null {
  return useFactory((s) => {
    const id = s.openTask ?? s.selected;
    if (id === null || !s.factory) return null;
    const card = s.factory.cards.find((c) => c.id === id) ?? s.factory.setAside.find((c) => c.id === id);
    return card ? ticketOf(card) : null;
  });
}

/** The justification of a request, by the settings' `pim.reason`. */
export const reasonFor = (template: string | undefined, ticket: string | null, action: string): string =>
  pimReason(template || DEFAULT_REASON, ticket, action);
