/**
 * What an agent did in a turn, for features that check it before the turn counts as finished (API
 * testing: a new endpoint needs a flow), and the commands it runs while it runs them.
 */
import type { AgentEntry } from "@/bindings";
import type { AgentCommandEvent, AgentTurnEnd } from "@/workbench/contributions";
import { isBusy } from "./model";
import { cancelTask, loadEntries, useAgents } from "./store";

type Tool = Extract<AgentEntry, { type: "tool" }>;

/** The files a turn's tools edited and the commands it ran, since the last message someone sent. */
export function turnOf(entries: readonly AgentEntry[]): Pick<AgentTurnEnd, "edited" | "commands"> {
  const from = entries.findLastIndex((e) => e.type === "user");
  const tools = entries.slice(from + 1).filter((e): e is Tool => e.type === "tool");
  return {
    edited: [
      ...new Set(
        tools.filter((t) => t.kind === "edit" && t.status === "completed").flatMap((t) => t.locations.map(String)),
      ),
    ],
    commands: tools.filter((t) => t.kind === "execute").map((t) => t.command ?? t.title),
  };
}

export function onTurnEnd(listener: (turn: AgentTurnEnd) => void): () => void {
  return useAgents.subscribe((s, prev) => {
    if (s.tasks === prev.tasks) return;
    for (const [id, task] of s.tasks) {
      const before = prev.tasks.get(id);
      if (!before || before === task || !isBusy(before.status) || task.status !== "ready") continue;
      void (async () => {
        if (!useAgents.getState().entries.has(id)) await loadEntries(id);
        listener({ taskId: id, ...turnOf(useAgents.getState().entries.get(id) ?? []) });
      })().catch(() => {});
    }
  });
}

export function onAgentCommand(listener: (event: AgentCommandEvent) => void): () => void {
  const running = new Set<string>();
  return useAgents.subscribe((s, prev) => {
    if (s.entries === prev.entries) return;
    for (const [taskId, list] of s.entries) {
      if (prev.entries.get(taskId) === list) continue;
      // Only the end of a conversation runs.
      for (const e of list.slice(-12)) {
        if (e.type !== "tool" || e.kind !== "execute") continue;
        const key = `${taskId}\n${e.id}`;
        const live = e.status === "pending" || e.status === "running";
        const command = e.command ?? e.title;
        // The entry is there before the agent has written the command in it.
        if (live && e.command && !running.has(key)) {
          running.add(key);
          listener({ taskId, id: e.id, command, running: true });
        } else if (!live && running.delete(key)) listener({ taskId, id: e.id, command, running: false });
      }
    }
  });
}

/** Stops the task's turn and tells it why. */
export async function interrupt(
  taskId: string,
  message: string | undefined,
  send: (task: string, text: string) => Promise<void>,
): Promise<void> {
  await cancelTask(taskId);
  if (message) await send(taskId, message);
}
