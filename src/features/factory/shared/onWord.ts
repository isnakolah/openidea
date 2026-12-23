/**
 * What was done because the person told the Lead to: a task closed without proof, a ticket
 * moved in Jira. A task somebody merged outside the factory is closed without proof as well. */
import type { AskedFor, ClosedOnWord, FactoryAction, LeadChange, TaskCard, TicketStep } from "@/platform/ipc";

/** `null`: the task is open, or done with proof. */
export const closedOnWord = (card: Pick<TaskCard, "state" | "closed">): ClosedOnWord | null =>
  (card.state === "done" && card.closed) || null;

/** Puts the task back where it was, by the Lead's record of closing it if there is one. */
export const reopening = (task: number, { change }: ClosedOnWord): FactoryAction =>
  change ? { type: "undoChange", change } : { type: "reopen", tasks: [task], message: null };

/** The person's own words that asked for this. */
export const askedFor = (change: LeadChange): AskedFor | null => change.asked ?? null;

/** The step in Jira this record is about. */
export const ticketStep = (change: LeadChange): TicketStep | null => change.ticket ?? null;
