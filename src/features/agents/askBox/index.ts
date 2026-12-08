/** The context menus' ask box and the `agents.enqueue` action it and comments send through. */
import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { isVirtualUri } from "@/platform/virtualDocs";
import { notifications, registerContextMenuHeader, type ContextMenuTarget } from "@/workbench/contributions";
import { contextMenuAskEnabled } from "../agentSettings";
import { agentIcon, useAgents } from "../store";
import { AskBox } from "./AskBox";
import { enqueue, enqueueDestination, pruneQueuedAsks } from "./enqueue";
import { isEnqueueArg } from "./model";

/** The agent a question asked now would go to: the destination chat's, else New Task's. */
function destinationAgent(): { agent: string; icon: string } {
  const s = useAgents.getState();
  const { taskId } = enqueueDestination();
  const id = (taskId ? s.tasks.get(taskId)?.provider : undefined) ?? s.draft.provider ?? s.providers[0]?.id;
  const provider = s.providers.find((p) => p.id === id) ?? s.providers[0];
  if (!provider) return { agent: "Claude", icon: "agent-claude" };
  return { agent: provider.name, icon: agentIcon(provider.id, s.providers) };
}

/** Whether the ask box goes on a menu opened on `target`. */
export function offersAskBox(target: ContextMenuTarget): boolean {
  const project = useProject.getState();
  if (!project.project || !contextMenuAskEnabled(project.settings?.agents)) return false;
  return !("path" in target) || !isVirtualUri(target.path);
}

export function activateAskBox(): () => void {
  const disposers = [
    registerActions([
      {
        id: "agents.enqueue",
        title: "Send to Current Chat",
        description:
          "Sends `arg.text` to the chat you're in (or, with `preferSessionForPath`, the open session that wrote that file), queued while the agent works. `arg.context`: what it is about, `{ label, path?, startLine?, endLine? (1-based), body? }[]`; `arg.origin`: `askBox` or `comment`.",
        category: "Agents",
        icon: "toolwindow-agents",
        when: "projectOpen",
        hidden: true,
        enabled: ({ arg }) => isEnqueueArg(arg),
        run: async ({ arg }) => {
          if (!isEnqueueArg(arg)) return;
          try {
            await enqueue(arg);
          } catch (e) {
            notifications().notify({
              level: "error",
              title: "Couldn't send the message",
              body: e instanceof Error ? e.message : String(e),
            });
            throw e;
          }
        },
      },
    ]),
    registerContextMenuHeader({
      id: "agents.askBox",
      header: (target) => {
        if (!offersAskBox(target)) return null;
        const { agent, icon } = destinationAgent();
        return (api) => createElement(AskBox, { target, api, agent, icon });
      },
    }),
    useAgents.subscribe((s, prev) => {
      if (s.tasks !== prev.tasks) pruneQueuedAsks(s.tasks);
    }),
  ];
  return () => disposers.forEach((d) => d());
}
