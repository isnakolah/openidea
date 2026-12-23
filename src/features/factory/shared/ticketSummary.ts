/** Which card is for which Jira ticket. */
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";

/** The ticket a card is for: the one it was handed over from or linked to by its key. */
export function ticketOf(card: Pick<TaskCard, "ticket" | "external" | "mirror">): string | null {
  if (card.mirror) return card.mirror.key;
  if (card.ticket) return card.ticket;
  const { external } = card;
  return external?.provider.toLowerCase() === "jira" ? external.label : null;
}

const same = (key: string) => (card: TaskCard) => ticketOf(card)?.toUpperCase() === key.toUpperCase();

const everyCard = (factory: Pick<FactorySnapshot, "cards" | "setAside">) => [...factory.cards, ...factory.setAside];

/** The team's task for ticket `key`. Work that goes on comes before what is done or set aside. */
export function taskOfTicket(factory: Pick<FactorySnapshot, "cards" | "setAside">, key: string): TaskCard | null {
  const found = everyCard(factory).filter((c) => !c.mirror && same(key)(c));
  return found.find((c) => c.state !== "done" && factory.cards.includes(c)) ?? found[0] ?? null;
}

/** The card that only shows ticket `key` as Jira has it. */
export const cardOfTicket = (factory: Pick<FactorySnapshot, "cards" | "setAside">, key: string): TaskCard | null =>
  everyCard(factory).find((c) => !!c.mirror && same(key)(c)) ?? null;
