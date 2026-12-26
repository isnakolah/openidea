/** Where the paths of a change start. */
import type { TaskDetail } from "@/platform/ipc";
import { useRepositoryHolding } from "@/workbench/contributions";
import { filesOf } from "../checksModel";
import { repositoryOf } from "../../shared/repository";
import { useFactory } from "../../store";

/**
 * The top folders of the task's repository and of its worktree. A change names its files from there, and the
 * project can be a folder further down. A task in another repository has its commits only there.
 */
export function useTops(detail: TaskDetail, project: string | null): { root: string | null; checkout: string | null } {
  // The repository that holds the project's files, which can also be the project's own folder.
  const root = useRepositoryHolding(project === null ? null : `${project}/.`) ?? project;
  const elsewhere = useElsewhereRoot(detail);
  const isThere = detail.workspace.state === "ready" && detail.workspace.path !== null;
  if (elsewhere !== null) return { root: elsewhere, checkout: isThere ? filesOf(detail, elsewhere).top : null };
  if (project === null || root === null || !isThere) return { root, checkout: null };
  return { root, checkout: filesOf(detail, project, project.slice(root.length + 1)).top };
}

/** The top folder of the task's repository when that is not the project's; `null` at home. */
export function useElsewhereRoot(detail: Pick<TaskDetail, "card">): string | null {
  return useFactory((s) => (s.factory ? (repositoryOf(detail.card, s.factory)?.root ?? null) : null));
}
