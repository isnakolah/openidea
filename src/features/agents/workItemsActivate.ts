/** Registers Switch Work Item: its action (⌥⇧N by default) and its popup. */
import { registerActions } from "@/platform/actions";
import { lazyWhen } from "@/ui";
import { registerOverlay } from "@/workbench/contributions";
import { closeSwitcher, openSwitcher, useWorkItemUi } from "./workItemState";

export function activateWorkItems(): () => void {
  const disposers = [
    registerActions([
      {
        id: "agents.switchWorkItem",
        title: "Switch Work Item…",
        description:
          "Moves this window into another work item's worktree or branch and shows its agent session; Alt+Enter opens only the chat.",
        category: "Agents",
        icon: "branch",
        when: "projectOpen",
        keywords: ["agent", "task", "worktree", "issue", "context", "open task"],
        run: () => (useWorkItemUi.getState().switcher.open ? closeSwitcher() : openSwitcher(null)),
      },
    ]),
    registerOverlay({
      id: "agents.switchWorkItem",
      component: lazyWhen(
        () => useWorkItemUi((s) => s.switcher.open),
        () => import("./SwitchWorkItem").then((m) => m.SwitchWorkItemOverlay),
      ),
    }),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}
