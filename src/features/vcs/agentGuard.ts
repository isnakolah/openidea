/** Asks before Git takes the files or the branch from under an agent (`agentsAtWork.ts`). */
import { agentsAt, agentsIn, mayDisturbAgents } from "@/workbench/agentsAtWork";
import { currentRepoRoot, repoOf } from "./store";

/** `null` is the selected repository. */
export function mayChangeRepos(repos: readonly (string | null)[]): Promise<boolean> {
  return mayDisturbAgents(repos.map((repo) => repo ?? currentRepoRoot()).filter((root) => root !== null));
}

export const mayChangeFiles = (paths: readonly string[]): Promise<boolean> =>
  mayDisturbAgents(
    [...new Set(paths.map((path) => repoOf(path)))].filter((root) => root !== null),
    paths,
  );

/** Takes back lines of the file at `path`: at once, or where an agent works, once the person said so. */
export function changeLines(path: string, change: () => void): void {
  const root = repoOf(path);
  if (!agentsAt(path).length && (!root || !agentsIn(root).length)) return change();
  void mayChangeFiles([path]).then((ok) => {
    if (ok) change();
  });
}
