/** Where the paths of a change start. */
import { repoOf, useVcs } from "@/features/vcs/store";
import type { TaskDetail } from "@/platform/ipc";
import { filesOf } from "../checksModel";

/**
 * The top folders of the project's repository and of the task's worktree. A change names its files from
 * there, and the project can be a folder further down.
 */
export function useTops(detail: TaskDetail, project: string | null): { root: string | null; checkout: string | null } {
  // The repository that holds the project's files, which can also be the project's own folder.
  const root = useVcs((s) => (project === null ? null : (repoOf(`${project}/.`, s.roots) ?? project)));
  const isThere = detail.workspace.state === "ready" && detail.workspace.path !== null;
  if (project === null || root === null || !isThere) return { root, checkout: null };
  return { root, checkout: filesOf(detail, project, project.slice(root.length + 1)).top };
}
