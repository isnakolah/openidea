/**
 * The folders of the repositories the project's team works with. The factory publishes them; the Project
 * window lists them. Without a factory, or while its own repository is the only one, there are none.
 */
import { create } from "zustand";

export interface RepositoryFolder {
  id: string;
  name: string;
  /** Its main checkout. */
  root: string;
  /** What is checked out there; `null` when nobody could say. */
  branch: string | null;
}

/** The other repositories that are on this machine, home left out. */
export const useRepositoryFolders = create<{ folders: readonly RepositoryFolder[] }>(() => ({ folders: [] }));

const isSame = (a: RepositoryFolder, b: RepositoryFolder | undefined) =>
  !!b && a.id === b.id && a.name === b.name && a.root === b.root && a.branch === b.branch;

export function publishRepositoryFolders(folders: readonly RepositoryFolder[]): void {
  const before = useRepositoryFolders.getState().folders;
  if (before.length === folders.length && folders.every((f, i) => isSame(f, before[i]))) return;
  useRepositoryFolders.setState({ folders });
}
