/**
 * Repositories beside the project: with a factory that works in several, the Project window also shows the
 * repository of the place the window is at, or every one. They are contributed roots of the same tree.
 */
import { create } from "zustand";
import { samePath } from "@/platform/project";
import { isSameOrInside } from "@/platform/paths";
import { registerProjectViewRoot, type ShownRepositories, type WorkPlace } from "@/workbench/contributions";
import type { RepositoryFolder } from "@/workbench/contributions/repositoryFolders";

export interface RepositoryRoot {
  id: string;
  name: string;
  path: string;
  /** The task's name, or the branch of a main checkout. */
  note: string | null;
  /** The repository of the shown place, above home. */
  here: boolean;
  /** Whose folder it is: a task's or a pull request's. `null`: the main checkout, which is only looked at. */
  of: "task" | "review" | null;
}

interface RepositoryRoots {
  roots: readonly RepositoryRoot[];
  /** Home's branch, for its row beside the others. */
  homeBranch: string | null;
}

export const useRepositoryRoots = create<RepositoryRoots>(() => ({ roots: [], homeBranch: null }));

/** The place is in a repository that is not home. */
export const isElsewhere = (place: WorkPlace | null): place is WorkPlace =>
  !!place && !place.isProject && !!place.repository && !place.repository.home;

/**
 * What the tree shows beside `own`, the project's own roots: the repository of `place` first, then with "all" the
 * main checkouts of the others. Each repository is there once.
 */
export function repositoryRootsOf(
  place: WorkPlace | null,
  folders: readonly RepositoryFolder[],
  shown: ShownRepositories,
  own: readonly string[],
): RepositoryRoot[] {
  const all: RepositoryRoot[] = [];
  if (isElsewhere(place)) {
    const { id, name, root } = place.repository!;
    const isMain = samePath(place.root, root);
    all.push({
      id,
      name,
      path: place.root,
      note: place.ref || place.branch,
      here: true,
      of: isMain ? null : place.task === null || place.id.startsWith("pr:") ? "review" : "task",
    });
  }
  if (shown === "all")
    for (const { id, name, root, branch } of folders)
      if (!all.some((r) => r.id === id)) all.push({ id, name, path: root, note: branch, here: false, of: null });
  // One inside the project is in its tree already; around it, it would take the project's files.
  return all.filter((r) => !own.some((o) => isSameOrInside(r.path, o) || isSameOrInside(o, r.path)));
}

const PREFIX = "repository:";
export const isRepositoryRoot = (root: { id?: string }): boolean => !!root.id?.startsWith(PREFIX);

export const repositoryRootAt = (path: string): RepositoryRoot | undefined =>
  useRepositoryRoots.getState().roots.find((r) => r.path === path);

const registered = new Map<string, { key: string; off: () => void }>();

/** Puts `next` in the tree in place of what was there; what did not change stays registered. */
export function registerRepositoryRoots(next: readonly RepositoryRoot[], homeBranch: string | null): void {
  const { roots: before, homeBranch: was } = useRepositoryRoots.getState();
  const same = JSON.stringify(before) === JSON.stringify(next);
  if (same && was === homeBranch) return;
  // First, so that a row is never drawn without what is known of it.
  useRepositoryRoots.setState({ roots: same ? before : next, homeBranch });
  if (same) return;
  const kept = new Set<string>();
  next.forEach((root, i) => {
    kept.add(root.id);
    const key = JSON.stringify([root, i]);
    if (registered.get(root.id)?.key === key) return;
    // The same id replaces the one before it.
    const off = registerProjectViewRoot({
      id: PREFIX + root.id,
      label: root.name,
      icon: "repository",
      path: root.path,
      ...(root.note ? { detail: root.note } : {}),
      readOnly: root.of === null,
      beforeProject: root.here,
      // Above the module groups of a build (-200), or below home's content roots (-100) and above the libraries.
      order: root.here ? -300 : -20 + i / 1000,
    });
    registered.set(root.id, { key, off });
  });
  for (const [id, { off }] of registered)
    if (!kept.has(id)) {
      registered.delete(id);
      off();
    }
}
