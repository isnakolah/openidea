import { useEffect, useMemo } from "react";
import { registerActions } from "@/platform/actions";
import { tx, txPart } from "@/platform/i18n";
import {
  setShownRepositories,
  useShownRepositories,
  useWorkPlace,
  useWorkPlaces,
  type ShownRepositories,
} from "@/workbench/contributions";
import { useRepositoryFolders } from "@/workbench/contributions/repositoryFolders";
import { isElsewhere, repositoryRootsOf } from "./repositoryRoots";
import { showRepositoryRoots, useProjectTree } from "./store";

export const SHOWN_REPOSITORIES: ReadonlyArray<readonly [ShownRepositories, string]> = [
  ["here", "Home and Where I Am"],
  ["all", "Every Repository"],
];

/** The project's team works in more than its own repository. */
export function useHasRepositories(): boolean {
  const place = useWorkPlace();
  const known = useRepositoryFolders((s) => s.folders.length > 0);
  return known || isElsewhere(place);
}

/** Keeps the tree's repositories in step with the shown place, also while the Project window is hidden. */
export function RepositoryRootsHost() {
  const place = useWorkPlace();
  const folders = useRepositoryFolders((s) => s.folders);
  const shown = useShownRepositories();
  const root = useProjectTree((s) => s.root);
  const members = useProjectTree((s) => s.members);
  const homeBranch = useWorkPlaces((s) => s.places.find((p) => p.isProject)?.branch ?? null);
  const roots = useMemo(
    () => (root ? repositoryRootsOf(place, folders, shown, [root, ...(members ?? [])]) : []),
    [place, folders, shown, root, members],
  );
  useEffect(() => showRepositoryRoots(roots, homeBranch), [roots, homeBranch]);
  useEffect(() => () => showRepositoryRoots([], null), []);

  const has = useHasRepositories();
  // Only there with other repositories, so that every other project has the actions it had.
  useEffect(() => {
    if (!has) return;
    return registerActions(
      SHOWN_REPOSITORIES.map(([id, label]) => ({
        id: `project.repositories.${id}`,
        title: tx`Project View: ${txPart(label)}`,
        category: "View",
        keywords: ["project", "tree", "repository", "factory"],
        toggled: () => shown === id,
        run: () => setShownRepositories(id),
      })),
    );
  }, [has, shown]);
  return null;
}
