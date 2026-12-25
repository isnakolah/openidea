/** Where a repository of the factory has its folder, and whether this window stands in it. */
import type { ProjectInfo } from "@/platform/ipc";
import { samePath, useProject } from "@/platform/project";
import { useFactory } from "../store";
import { repositoriesOf } from "./repository";
import { HOME, type RepositoryId, type RepositorySummary } from "./repositoryTypes";

/** The repository of `all` this window has open: home, except after Edit There on a task elsewhere. */
export const repositoryOfWindow = (
  all: readonly RepositorySummary[],
  project: Pick<ProjectInfo, "root" | "repositoryRoot">,
): RepositorySummary | undefined =>
  all.find((r) => r.root !== null && samePath(r.root, project.repositoryRoot || project.root)) ??
  all.find((r) => r.home);

export interface RepositoryFolder {
  /** This window's own folder, else the main checkout; `null` while it has none on this computer. */
  root: string | null;
  name: string;
  /** Another repository than the one the window has open. */
  away: boolean;
}

export function folderOfRepository(id: RepositoryId | null | undefined): RepositoryFolder {
  const { project } = useProject.getState();
  const { factory } = useFactory.getState();
  const here = { root: project?.root ?? null, name: project?.name ?? "", away: false };
  const all = factory ? repositoriesOf(factory) : [];
  const wanted = id || HOME;
  if (!project || (all.length === 0 && wanted === HOME)) return here;
  const found = all.find((r) => r.id === wanted);
  // One nobody knows any more is not taken for the project.
  if (!found) return { root: null, name: wanted, away: true };
  return repositoryOfWindow(all, project) === found ? here : { root: found.root, name: found.name, away: true };
}
