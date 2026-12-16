/** The context menus' ask box and the `agents.enqueue` action it and comments send through. */
import { createElement } from "react";
import type { AgentEntry } from "@/bindings";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { isVirtualUri } from "@/platform/virtualDocs";
import {
  notifications,
  registerContextMenuHeader,
  setDocumentAuthor,
  type ContextMenuTarget,
} from "@/workbench/contributions";
import { contextMenuAskEnabled } from "@/platform/agentSettings";
import { agentIcon, useAgents } from "../store";
import { AskBox } from "./AskBox";
import { enqueue, enqueueDestination, pruneQueuedAsks } from "./enqueue";
import { isEnqueueArg } from "./model";
import { askAside, isAskAsideArg } from "../sideQuestion/store";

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
          "Sends `arg.text` to the chat you're in (or, with `preferSessionForPath`, the open session that wrote that file), queued while the agent works. `arg.context`: what it is about, `{ label, path?, startLine?, endLine? (1-based), body? }[]`; `arg.origin`: `askBox` or `comment`; `arg.onProgress` is told when it is queued, worked on and answered.",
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
      {
        id: "agents.askAside",
        title: "Ask Beside the Current Chat",
        description:
          "Asks the agent of the chat `agents.enqueue` would send to, beside the turn it is running; the question and the answer stay out of the conversation. `arg.text`: the question; `arg.alone`: what a short hidden task is asked instead when no chat can answer; `arg.onAnswer` gets the answer, and isn't called when nobody can.",
        category: "Agents",
        icon: "toolwindow-agents",
        when: "projectOpen",
        hidden: true,
        enabled: ({ arg }) => isAskAsideArg(arg),
        run: ({ arg }) => (isAskAsideArg(arg) ? askAside(arg) : undefined),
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
      if (s.entries !== prev.entries) recordAuthors(s.entries, prev.entries);
    }),
  ];
  return () => disposers.forEach((d) => d());
}

/** Files a task edits are its documents: a comment on one goes to that task (`pickSession`). */
function recordAuthors(
  entries: ReadonlyMap<string, readonly AgentEntry[]>,
  before: ReadonlyMap<string, readonly AgentEntry[]>,
) {
  for (const [task, list] of entries) {
    const old = before.get(task);
    if (old === list) continue;
    // Entries grow at the end; a list that was replaced is read whole.
    const from = old && old.length <= list.length && old[0] === list[0] ? Math.max(0, old.length - 1) : 0;
    for (let i = from; i < list.length; i++) {
      const e = list[i]!;
      if (e.type === "tool" && e.kind === "edit" && e.status === "completed")
        for (const path of e.locations) setDocumentAuthor(path, task);
    }
  }
}
