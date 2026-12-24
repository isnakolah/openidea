/** What other features use of version control: the repositories, and the diff viewer in their own pages. */
import { lazy } from "react";
import { provideDiffViewer, provideRepositories } from "@/workbench/contributions";
import { loadSide } from "./diffInput";
import { ShownPlaceLine } from "./PlaceLine";
import { currentRepo, readStatusOf, repoOf, useVcs, workingRoot } from "./store";

export function provideVcsServices(): () => void {
  const offs = [
    provideRepositories({
      selected: currentRepo,
      holding: (path) => repoOf(path),
      shownWorktreeOf: () => useVcs.getState().place?.of ?? null,
      workingRoot: (root) => workingRoot(root),
      readStatus: readStatusOf,
      subscribe: (changed) => useVcs.subscribe(changed),
      ShownPlaceLine,
    }),
    provideDiffViewer({
      Items: lazy(() => import("./ItemsDiff").then((m) => ({ default: m.ItemsDiff }))),
      readSide: loadSide,
    }),
  ];
  return () => offs.forEach((off) => off());
}
