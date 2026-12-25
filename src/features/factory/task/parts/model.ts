/** A task that is worked on in sub-tasks, one for each repository, and what belongs to what. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { nameOf, taskTitle } from "../../shared/names";
import { isElsewhere, repositoriesOf, repositoryId } from "../../shared/repository";
import type { InRepository, RepositoryId, WithRepositories } from "../../shared/repositoryTypes";
import { ticketOf } from "../../shared/ticketSummary";
import type { InParts, Parts, UnderTicket } from "./types";

type Card = TaskCard & InParts & InRepository;
type Cards = Pick<FactorySnapshot, "cards"> & Partial<Pick<FactorySnapshot, "setAside">>;

/** How far its sub-tasks are; `null` for a task that is worked on itself. */
export const partsOf = (card: InParts): Parts | null => (card.parts && card.parts.total > 0 ? card.parts : null);

export const isParent = (card: InParts): boolean => partsOf(card) !== null;

/** It is one of several the team divided a task into. */
export const isPart = (card: InParts): boolean => card.partOf != null;

/**
 * The task `card` is a sub-task of. For a ticket that Jira has as a sub-task: the card of the ticket above it, while
 * the board has one.
 */
export function parentOf(card: Card, { cards, setAside = [] }: Cards): TaskCard | null {
  if (card.partOf != null) {
    const is = (c: TaskCard) => c.id === card.partOf;
    return cards.find(is) ?? setAside.find(is) ?? null;
  }
  const key = (card.mirror as UnderTicket | null | undefined)?.parent?.toUpperCase();
  if (!key) return null;
  const above = cards.filter((c) => c.id !== card.id && ticketOf(c)?.toUpperCase() === key);
  return above.find((c) => !c.mirror) ?? above[0] ?? null;
}

/** "Sub-task of CRT-820 Guests can cancel an order". */
export function subTaskOf(parent: TaskCard): string {
  const title = taskTitle(parent);
  return tx`Sub-task of ${title}`;
}

/** The sub-tasks of `parent` in the order they were made, which is that of landing; those set aside come last. */
export function partCards(parent: Pick<TaskCard, "id">, { cards, setAside = [] }: Cards): TaskCard[] {
  const mine = (all: readonly TaskCard[]) =>
    all.filter((c) => (c as InParts).partOf === parent.id).sort((a, b) => a.id - b.id);
  return [...mine(cards), ...mine(setAside)];
}

/** The name of the repository a sub-task is in, home as well: each of them has another one. */
export function placeName(card: Card, factory: WithRepositories): string | null {
  const id = repositoryId(card);
  return repositoriesOf(factory).find((r) => r.id === id)?.name ?? (isElsewhere(card) ? id : null);
}

/** What a filter finds a card by, besides the card itself. */
export interface Family {
  /** Where it is worked on: for a task with sub-tasks, where those are. */
  repositories: readonly RepositoryId[];
  /** What the task above it is called. */
  parent: string | null;
}

export function familyOf(card: Card, factory: Cards): Family {
  const above = parentOf(card, factory);
  const repositories = isParent(card)
    ? [...new Set(partCards(card, { cards: factory.cards }).map(repositoryId))]
    : [repositoryId(card)];
  return { repositories, parent: above && nameOf(above) };
}

/**
 * Each sub-task right behind the task it belongs to, where both stand in one column and `isFree` lets it move. The
 * order of all others stays.
 */
export function underParents(
  cards: readonly TaskCard[],
  factory: Cards,
  isFree: (card: TaskCard, parent: TaskCard) => boolean,
): TaskCard[] {
  const here = new Set(cards.map((c) => c.id));
  const under = new Map<number, TaskCard[]>();
  const rest = cards.filter((card) => {
    const above = parentOf(card, factory);
    // Never below one that moves itself: it would be lost.
    if (!above || !here.has(above.id) || parentOf(above, factory) || !isFree(card, above)) return true;
    under.set(above.id, [...(under.get(above.id) ?? []), card]);
    return false;
  });
  return under.size ? rest.flatMap((c) => [c, ...(under.get(c.id) ?? [])]) : [...cards];
}
