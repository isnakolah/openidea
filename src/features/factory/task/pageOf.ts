/** What a tab shows: the team's task, a Jira ticket nobody on the team has, or a pull request to review. */
import type { FactorySnapshot, JiraDossier, TaskCard, TaskDetail } from "@/platform/ipc";
import { cardOfTicket, taskOfTicket, ticketOf } from "../shared/ticketSummary";

export type PageOf =
  | { kind: "task"; detail: TaskDetail }
  | { kind: "ticket"; key: string; card: TaskCard | null; dossier: JiraDossier | null }
  | { kind: "review"; detail: TaskDetail };

type Known = Pick<FactorySnapshot, "cards" | "setAside">;

/** The card whose page is the page of ticket `key`: the team's task for it, else the card that shows it. */
export const numberOf = (factory: Known | null | undefined, key: string): number | null =>
  factory ? ((taskOfTicket(factory, key) ?? cardOfTicket(factory, key))?.id ?? null) : null;

/** The page of a card. A ticket the person no longer follows stays readable, without its card. */
export function pageOf(detail: TaskDetail, factory: Known, dossier: JiraDossier | null): PageOf {
  const { card } = detail;
  if (card.review) return { kind: "review", detail };
  if (!card.mirror) return { kind: "task", detail };
  const left = card.mirror.kind === "following" && factory.setAside.some((c) => c.id === card.id);
  return { kind: "ticket", key: card.mirror.key, card: left ? null : card, dossier };
}

export const cardOf = (page: PageOf): TaskCard | null => (page.kind === "ticket" ? page.card : page.detail.card);

/** What the page is kept by: the number of its card, or the ticket's key. */
export const idOf = (page: PageOf): number | string => cardOf(page)?.id ?? (page.kind === "ticket" ? page.key : 0);

/** The Jira ticket the page is about. */
export const keyOf = (page: PageOf): string | null =>
  page.kind === "ticket" ? page.key : (page.detail.ticket?.key ?? ticketOf(page.detail.card));

/** Where that ticket is in Jira, as far as anybody told. */
export function jiraUrlOf(page: PageOf, dossier: JiraDossier | null): string | null {
  const external = cardOf(page)?.external;
  return (
    dossier?.issue.url ??
    (page.kind === "ticket" ? null : page.detail.ticket?.url) ??
    (external?.provider.toLowerCase() === "jira" ? external.url : null)
  );
}
