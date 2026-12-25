/** What the first work in a repository asks the host. */
import { useEffect, useState } from "react";
import { factoryClient } from "../../client";
import {
  type RepositorySource,
  type RepositorySummary,
  type Terms,
} from "../../shared/repositoryTypes";
import { act } from "../../store";
import { noLanding, type FirstWorkAsk } from "./model";

export const approveWork = (repository: RepositorySummary, terms: Terms) =>
  act({
    type: "approveWork",
    repository: repository.id,
    terms,
    revision: repository.revision,
  });

export const refuseWork = ({
  repository,
  task,
}: Pick<FirstWorkAsk, "repository" | "task">) =>
  act({ type: "refuseWork", repository: repository.id, task });

const sourceOf = ({
  root,
  remote,
}: RepositorySummary): RepositorySource | null =>
  root
    ? { type: "folder", path: root }
    : remote
      ? { type: "address", url: remote }
      : null;

/** Whether finished work can land in a repository, as far as a look can tell. */
export type Landing =
  { state: "looking" | "open" | "failed" } | { state: "closed"; why: string };

const LOOKING: Landing = { state: "looking" };
const OPEN: Landing = { state: "open" };

/** Where a look found a way to land: not asked again, for it may ask the Git host. */
const known = new Set<string>();

export const forgetLanding = () => known.clear();

/** With what looks again. */
export function useLanding(
  project: string,
  repository: RepositorySummary,
): [Landing, () => void] {
  const source = sourceOf(repository);
  const place =
    source &&
    JSON.stringify([source, project, repository.id, repository.remote]);
  /** The host has it from an earlier look, which only a new one can change. */
  const isNowhere = noLanding(repository) !== null;
  const [found, setFound] = useState<{
    place: string;
    landing: Landing;
  } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!place || (known.has(place) && !isNowhere)) return;
    const stop = new AbortController();
    const tell = (landing: Landing) => {
      if (!stop.signal.aborted) setFound({ place, landing });
    };
    const [of] = JSON.parse(place) as [RepositorySource];
    factoryClient()
      .repositoryLook(stop.signal, of)
      .then(
        ({ landing }) => {
          if (!landing) known.add(place);
          tell(landing ? { state: "closed", why: landing } : OPEN);
        },
        () => tell({ state: "failed" }),
      );
    return () => stop.abort();
  }, [place, isNowhere, tries]);
  const again = () => {
    setFound(null);
    setTries((n) => n + 1);
  };
  // Without a folder and an address there is nothing to look at: getting it ready says what is missing.
  if (!place || known.has(place)) return [OPEN, again];
  return [found?.place === place ? found.landing : LOOKING, again];
}
