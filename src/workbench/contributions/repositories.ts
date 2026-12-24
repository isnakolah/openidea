/**
 * The repositories of the project and the one Git works in, for features that act on them. The VCS
 * feature provides it; without it everything is about the project itself.
 */
import { createElement, useSyncExternalStore, type ComponentType } from "react";
import { create } from "zustand";
import { call, commands, type FileStatus } from "@/platform/ipc";

export interface RepositoryService {
  /** The repository that is selected; `null` until one is known. */
  selected: () => string | null;
  /** The innermost repository that holds `path`. */
  holding: (path: string) => string | null;
  /** The repository of the project that the shown worktree is of; `null` while the project is shown. */
  shownWorktreeOf: () => string | null;
  /** Where work on the repository at `root` (`null`: the primary one) is done: in its worktree that is shown, else there. */
  workingRoot: (root: string | null) => string | null;
  /** Read now: the changes in the worktree that is shown when `root` is its folder, else those of the whole project. */
  readStatus: (root: string) => Promise<FileStatus[]>;
  subscribe: (changed: () => void) => () => void;
  /** The line that names the folder Git works in, where that is not the project. */
  ShownPlaceLine: ComponentType;
}

const useRepositories = create<{ service: RepositoryService | null }>(() => ({ service: null }));

export function provideRepositories(service: RepositoryService): () => void {
  useRepositories.setState({ service });
  return () => {
    if (useRepositories.getState().service === service) useRepositories.setState({ service: null });
  };
}

const service = () => useRepositories.getState().service;

export const selectedRepository = (): string | null => service()?.selected() ?? null;

export const shownWorktreeOf = (): string | null => service()?.shownWorktreeOf() ?? null;

export function workingRoot(root: string | null): string | null {
  const known = service();
  return known ? known.workingRoot(root) : root;
}

export const readStatusOf = (root: string): Promise<FileStatus[]> =>
  service()?.readStatus(root) ?? call(commands.vcsStatus());

const noChanges = () => () => {};

/** The innermost repository that holds `path`, as far as the repositories are known. */
export function useRepositoryHolding(path: string | null): string | null {
  const known = useRepositories((s) => s.service);
  return useSyncExternalStore(known?.subscribe ?? noChanges, () =>
    path === null ? null : (known?.holding(path) ?? null),
  );
}

/** "In orders.worktrees/CRT-733", and why Git can't work there; nothing while the project is shown. */
export function ShownPlaceLine() {
  const Line = useRepositories((s) => s.service?.ShownPlaceLine);
  return Line ? createElement(Line) : null;
}
