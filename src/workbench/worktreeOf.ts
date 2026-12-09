import { useEffect, useState } from "react";
import { call, commands, isTauri } from "@/platform/ipc";
import { useProject } from "@/platform/project";

export interface WorktreeOf {
  /** Name of the repository's main checkout folder: the project this worktree belongs to. */
  repo: string;
  /** Path of the main checkout. */
  mainPath: string;
}

const normalized = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
const baseName = (p: string) => normalized(p).slice(normalized(p).lastIndexOf("/") + 1);

/** The repository `root` is a linked worktree of, from Git's worktree list; null for a main checkout. */
export function worktreeOf(root: string, worktrees: readonly { path: string; main: boolean }[]): WorktreeOf | null {
  const here = worktrees.find((w) => normalized(w.path) === normalized(root));
  const main = worktrees.find((w) => w.main);
  return here && !here.main && main ? { repo: baseName(main.path), mainPath: main.path } : null;
}

/** Whether the window's project `root` is a linked Git worktree, and of which repository. */
export function useWorktreeOf(root: string | undefined): WorktreeOf | null {
  const [info, setInfo] = useState<{ root: string; of: WorktreeOf | null } | null>(null);
  // Asked once the window's open is over: during a switch the backend still has the checkout left.
  const opening = useProject((s) => s.openingPath !== null);
  useEffect(() => {
    if (!root || opening || !isTauri()) return;
    let live = true;
    void call(commands.vcsWorktrees(null))
      .then((list) => {
        if (live) setInfo({ root, of: worktreeOf(root, list) });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [root, opening]);
  return info && info.root === root ? info.of : null;
}
