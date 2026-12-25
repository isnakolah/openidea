/** Which repository a card is in. A factory that has only home answers as if there were none. */
import type { TaskCard } from "@/platform/ipc";
import {
  HOME,
  type InRepository,
  type RepositoryId,
  type RepositorySummary,
  type WithRepositories,
} from "./repositoryTypes";

type Placed = Pick<TaskCard, "id"> & InRepository;

const NONE: readonly RepositorySummary[] = [];

/** Home first; empty while home is alone. */
export function repositoriesOf(factory: WithRepositories): readonly RepositorySummary[] {
  const all = factory.repositories ?? NONE;
  return all.some((r) => !r.home) ? all : NONE;
}

/** By its id, with `home` for a card that names none. */
export const repositoryId = (card: Placed): RepositoryId => card.repository || HOME;

export const isElsewhere = (card: Placed): boolean => repositoryId(card) !== HOME;

/** `null` in home, and in a factory that has only home. */
export function repositoryOf(card: Placed, factory: WithRepositories): RepositorySummary | null {
  if (!isElsewhere(card)) return null;
  return repositoriesOf(factory).find((r) => r.id === card.repository) ?? null;
}

/** What the card says of it: its name, or its id while the list does not have it. `null` in home. */
export const repositoryName = (card: Placed, factory: WithRepositories): string | null =>
  isElsewhere(card) ? (repositoryOf(card, factory)?.name ?? repositoryId(card)) : null;

/** Nobody has begun it, so where it is worked on can still be chosen. Work of the person's own lies in home already. */
export const canBePlaced = (card: TaskCard): boolean =>
  !!card.mirror ||
  (card.state === "planned" && !card.own && !card.review && card.people.length === 0 && card.candidate === null);

/**
 * The person ruled its repository out and nobody chose another. One that is in a repository waits there for the same
 * reason until the team may work in it, and is placed.
 */
export const isUnplaced = (card: Placed & Pick<TaskCard, "hold">): boolean =>
  !isElsewhere(card) && (card.hold?.reason as string | undefined) === "repository";
