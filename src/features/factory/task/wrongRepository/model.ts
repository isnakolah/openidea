/** What the page of a task says of the question whether its work belongs in another repository. */
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { repositoriesOf, repositoryId } from "../../shared/repository";
import { HOME, type RepositoryId, type WithRepositories } from "../../shared/repositoryTypes";
import { isWrongRepository, leftOf, type AboutRepository, type Left } from "./types";

type Known = Pick<FactorySnapshot, "title" | "decisions"> & WithRepositories;

export interface Place {
  id: RepositoryId;
  name: string;
}

export interface WrongAsk {
  task: number;
  to: Place;
  here: Place;
  by: string;
  askedMs: number;
  why: string;
  evidence: readonly string[];
  /** What is written where the task is. */
  soFar: Left | null;
  /** It is no part of another task, so it can be divided. */
  canSplit: boolean;
}

export interface Moved {
  to: Place;
  atMs: number;
}

const placeOf = (id: RepositoryId, factory: Known): Place => {
  const found = repositoriesOf(factory).find((r) => r.id === id);
  return { id, name: found?.name ?? (id === HOME ? factory.title : id) };
};

/** The board may have a question before the page is read again, and has it no more once it is answered. */
export function askOf(detail: TaskDetail, factory: Known): WrongAsk | null {
  const { card } = detail;
  const isIt = (d: AboutRepository) => isWrongRepository(d) && d.task === card.id && d.state === "waiting";
  const asked = factory.decisions.find(isIt) as AboutRepository | undefined;
  if (!asked || card.hold?.reason === "setAside") return null;
  const here = repositoryId(card);
  return {
    task: card.id,
    to: placeOf(asked.repository || HOME, factory),
    here: placeOf(here, factory),
    by: asked.by,
    askedMs: asked.askedMs,
    why: asked.why ?? "",
    evidence: asked.impact,
    soFar: leftOf(detail).find((l) => l.repository === here) ?? null,
    canSplit: asked.options.some((o) => o.id === "both"),
  };
}

/** The last answer, as long as the task is where it moved it and not done there. */
export function movedOf(detail: TaskDetail, factory: Known): Moved | null {
  const { card } = detail;
  if (card.state === "done") return null;
  const answered = (detail.decisions as AboutRepository[]).filter(
    (d) => isWrongRepository(d) && d.state === "answered" && d.answeredMs !== null,
  );
  const last = answered.sort((a, b) => b.answeredMs! - a.answeredMs!)[0];
  if (last?.answer !== "move" || (last.repository || HOME) !== repositoryId(card)) return null;
  return { to: placeOf(repositoryId(card), factory), atMs: last.answeredMs! };
}
