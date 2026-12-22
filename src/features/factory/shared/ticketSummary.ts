/** The board's work by ticket: which card is for which ticket, and what is shown in place of the stages. */
import type { FactorySnapshot, TaskCard, TaskState } from "@/platform/ipc";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The board column a part stands for, and how many cards it counts. */
export interface SummaryPart {
  lane: Extract<TaskState, "building" | "review" | "done">;
  count: number;
}

/**
 * Cards being built and in review, and tasks whose version landed in the seven days before the
 * snapshot was read; parts with nothing in them are left out.
 */
export function ticketSummary(factory: Pick<FactorySnapshot, "cards" | "versions" | "host">): SummaryPart[] {
  const now = factory.host.asOfMs;
  const count = (state: TaskState) => factory.cards.filter((c) => c.state === state).length;
  const merged = new Set(
    factory.versions.filter((v) => v.task !== null && v.restores === null && now - v.atMs < WEEK_MS).map((v) => v.task),
  ).size;
  const parts: SummaryPart[] = [
    { lane: "building", count: count("building") },
    { lane: "review", count: count("review") },
    { lane: "done", count: merged },
  ];
  return parts.filter((p) => p.count > 0);
}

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
