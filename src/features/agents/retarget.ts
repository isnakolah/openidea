/**
 * "Retarget this window": a session that works through the IDE in a git worktree acts in the
 * window that shows its worktree. While the user follows it there, the editor, Run, changelists
 * and the Commit window are the worktree's, and the IDE's tools act on it. Starting such a task
 * moves the window onto its worktree; Show Here in the session header (or Switch to Session in
 * Sessions) moves it back after the user went elsewhere. Moving uses the warm checkout switch,
 * so the window stays and the checkout it leaves keeps running.
 */
import type { AgentTask, ProjectInfo } from "@/bindings";
import type { Action } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { useAgents } from "./store";
import { switchToWorkItem } from "./workItemSwitch";
import { workItemsNow } from "./workItemState";
import { itemOfTask, samePath } from "./workItems";

type Placed = Pick<AgentTask, "toolProfile" | "isolation" | "cwd">;

/** A session whose IDE tools act on its worktree, so the window must show the worktree for it to work. */
export const actsInWorktree = (task: Placed) => task.toolProfile === "workbench" && task.isolation === "worktree";

/** Whether the window's project (or one of its workspace's) is the checkout `cwd`. */
export function windowShows(project: ProjectInfo | null | undefined, cwd: string): boolean {
  if (!project) return false;
  if (samePath(project.root, cwd)) return true;
  return (project.workspace?.projects ?? []).some((p) => samePath(p, cwd));
}

/** Whether this window shows where `task` works; always true for a session in the project's checkout. */
export function useShowsCheckout(task: Placed): boolean {
  const project = useProject((s) => s.project);
  return !actsInWorktree(task) || windowShows(project, task.cwd);
}

/**
 * Moves this window onto the worktree session `id` works in and shows the session there. Does
 * nothing for a session in the project's checkout, or when the window already shows its worktree.
 */
export async function retargetWindow(id: string | null | undefined): Promise<void> {
  const task = id ? useAgents.getState().tasks.get(id) : undefined;
  if (!task || task.isolation !== "worktree" || windowShows(useProject.getState().project, task.cwd)) return;
  const item = itemOfTask(workItemsNow(), task.id);
  if (item) await switchToWorkItem(item, "workspace", task);
}

/**
 * The window follows the session the user looks at (docked in the Agent panel) when it moves to a
 * worktree of its own (`move_to_worktree`, the worktree card): sessions out of view move on their own.
 */
export function followMovedSessions(): () => void {
  const cwds = new Map<string, string>();
  return useAgents.subscribe((s) => {
    for (const task of s.tasks.values()) {
      const before = cwds.get(task.id);
      cwds.set(task.id, task.cwd);
      if (before === undefined || before === task.cwd || task.id !== s.docked) continue;
      void retargetWindow(task.id);
    }
  });
}

export const retargetActions: Action[] = [
  {
    id: "agents.retargetWindow",
    title: "Show Session's Worktree Here",
    description:
      "Moves this window onto the worktree the agent session works in, so its edits, runs, changelist and commit show here.",
    category: "Agents",
    icon: "layers",
    when: "projectOpen",
    keywords: ["agent", "worktree", "retarget", "follow", "switch", "window"],
    run: ({ arg }) => retargetWindow(typeof arg === "string" ? arg : useAgents.getState().docked),
  },
];
