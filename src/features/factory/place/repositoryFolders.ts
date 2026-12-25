/** Tells the IDE where the factory's other repositories are, for "Every Repository" in the Project window. */
import { call, commands, type FactorySnapshot } from "@/platform/ipc";
import { samePath } from "@/platform/project";
import { publishRepositoryFolders, type RepositoryFolder } from "@/workbench/contributions/repositoryFolders";
import { repositoriesOf } from "../shared/repository";
import type { RepositorySummary } from "../shared/repositoryTypes";
import { useFactory } from "../store";

type Here = RepositorySummary & { root: string };

const othersOf = (factory: FactorySnapshot | null | undefined): Here[] =>
  factory ? repositoriesOf(factory).filter((r): r is Here => !r.home && r.root !== null) : [];

const keyOf = (all: readonly Here[]) => JSON.stringify(all.map((r) => [r.id, r.name, r.root, r.work]));

/** The branch of the main checkout. Git is asked only where the team may work: elsewhere the host refuses. */
async function branchOf(repository: Here): Promise<string | null> {
  if (repository.work !== "works") return null;
  try {
    const trees = await call(commands.vcsWorktrees(repository.root));
    return trees.find((t) => samePath(t.path, repository.root))?.branch ?? null;
  } catch {
    return null;
  }
}

export function startRepositoryFolders(): () => void {
  let shown = keyOf([]);
  let branches = new Map<string, string | null>();
  let read = 0;

  const publish = (all: readonly Here[]) =>
    publishRepositoryFolders(
      all.map(({ id, name, root }): RepositoryFolder => ({ id, name, root, branch: branches.get(root) ?? null })),
    );
  const readBranches = async () => {
    const all = othersOf(useFactory.getState().factory);
    if (!all.length) return;
    const mine = ++read;
    const found = await Promise.all(all.map(async (r) => [r.root, await branchOf(r)] as const));
    if (mine !== read) return;
    branches = new Map(found);
    publish(all);
  };
  const look = () => {
    const all = othersOf(useFactory.getState().factory);
    const key = keyOf(all);
    if (key === shown) return;
    shown = key;
    // An answer about the list before this one is no longer of use.
    read++;
    publish(all);
    void readBranches();
  };

  look();
  const off = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory) look();
  });
  // Nothing watches these checkouts: a branch switched elsewhere is seen on the way back.
  const onFocus = () => void readBranches();
  window.addEventListener("focus", onFocus);
  return () => {
    read++;
    off();
    window.removeEventListener("focus", onFocus);
    publishRepositoryFolders([]);
  };
}
