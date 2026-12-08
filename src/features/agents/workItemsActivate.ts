/** Registers Switch Session (⌥⇧N by default): it opens Sessions, as ⇧⌘I and the session widget do. */
import { registerActions } from "@/platform/actions";
import { toggleSessions } from "./sessions/sessionsState";

export function activateWorkItems(): () => void {
  return registerActions([
    {
      id: "agents.switchWorkItem",
      title: "Switch Session…",
      description:
        "Opens Sessions: pick a session to move this window into its worktree and show it; Alt+Enter opens only its chat.",
      category: "Agents",
      icon: "branch",
      when: "projectOpen",
      keywords: ["agent", "task", "worktree", "issue", "context", "open task", "work item", "session"],
      run: toggleSessions,
    },
  ]);
}
