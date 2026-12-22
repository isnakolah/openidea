/**
 * What a checkout's window is told when the frame swaps to it to edit where a session works: each
 * checkout of a project has a window of its own, and the session opens in that one before it is
 * shown, so the swap lands on the finished picture.
 */
import type { AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { checkoutsHaveWindows, isOpenHere } from "@/workbench/switchCheckout";
import type { PreviousItem } from "./workItemState";

/** The action a checkout's window runs to show a session when the frame swaps to it. */
export const ARRIVE_ACTION = "agents.arriveAtSession";

/** What `ARRIVE_ACTION` is told: the session to show, and what the window the frame left knows. */
export interface SessionArrival {
  task: string;
  /** The work item the frame showed before, for Back. */
  previous?: PreviousItem | null;
  /** Bring the checkout up to date when nothing is in the way (Switch to Session). */
  pull?: boolean;
  /** The repository was fetched on the way, so a pull need not fetch again. */
  fetched?: boolean;
  /** The session was moved into this worktree on the way: the checkout it left, for Undo. */
  moved?: { from: string | null; created: boolean };
}

const trimmed = (path: string) => path.replace(/[\\/]+$/, "");
const within = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/**
 * Whether session `task` works on other files than this window has open: in a worktree of its own,
 * or in the project's own checkout seen from the window of a worktree. A session that works
 * outside the project (one imported from another folder) does not count.
 */
export function hasOwnFiles(task: Pick<AgentTask, "cwd" | "isolation">): boolean {
  if (!task.cwd || isOpenHere(task.cwd)) return false;
  if (task.isolation === "worktree") return true;
  const project = useProject.getState().project;
  if (!project) return false;
  const cwd = trimmed(task.cwd);
  // A session in a checkout may work in a folder of it.
  if (within(cwd, trimmed(project.root))) return false;
  // From a worktree's window, the project's own checkout is the other place it can be.
  return !!project.repositoryRoot && within(cwd, trimmed(project.repositoryRoot));
}

/** Whether going to where session `task` works shows another window: that checkout's own. */
export const worksElsewhere = (task: Pick<AgentTask, "cwd" | "isolation">): boolean =>
  checkoutsHaveWindows() && hasOwnFiles(task);
