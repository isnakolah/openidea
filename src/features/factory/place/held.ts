/**
 * Somebody of the team may be writing in a task's worktree, so its files are read-only for the
 * person until Edit There makes that worktree the window's project (`task/open.ts`).
 */
import { holdFolders } from "@/editor/api";
import { isSameOrInside } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { isOpenHere } from "@/workbench/switchCheckout";
import { useFactory } from "../store";
import { worktreesOf } from "./context";

/** Whether the worktree at `root` is another place than the project of this window. */
export function isElsewhere(root: string): boolean {
  const here = useProject.getState().project?.root;
  return !isOpenHere(root) && !(here && isSameOrInside(here, root));
}

export function startHolding(): () => void {
  let known: string[] = [];
  let held = "";
  let release = () => {};
  const follow = () => {
    const { factory, details } = useFactory.getState();
    // While it is read again after a switch, what is known of the worktrees still holds.
    if (factory !== undefined)
      known = factory
        ? worktreesOf(factory, details.values()).flatMap(({ root, task }) => (root && task !== null ? root : []))
        : [];
    const folders = [...new Set(known)].filter(isElsewhere).sort();
    if (folders.join("\n") === held) return;
    held = folders.join("\n");
    release = holdFolders("factory", folders);
  };
  follow();
  const off = [useFactory.subscribe(follow), useProject.subscribe(follow)];
  return () => {
    off.forEach((stop) => stop());
    release();
  };
}
