/**
 * One Commit changelist per agent session working in the project checkout: when a turn ends,
 * the files the session changed move into a changelist named after it (Spec §12). Sessions in
 * a worktree have a checkout of their own and need none.
 */
import type { AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call } from "@/platform/ipc";
import { taskDisplayTitle } from "./model";
import { useAgents } from "./store";

const BUSY = new Set<AgentTask["status"]>(["starting", "running"]);

/** The changelist name of a session: its title, shortened. */
export function changelistName(task: Pick<AgentTask, "title" | "automation" | "id">): string {
  const title = taskDisplayTitle(task).trim() || task.id.slice(0, 8);
  return title.length > 60 ? `${title.slice(0, 59)}…` : title;
}

/** Tasks whose turn just ended (busy before, not busy now) and that work in the project checkout. */
export function endedLocalTurns(
  before: ReadonlyMap<string, AgentTask>,
  after: ReadonlyMap<string, AgentTask>,
): AgentTask[] {
  const out: AgentTask[] = [];
  for (const [id, task] of after) {
    const prev = before.get(id);
    if (task.isolation === "local" && prev && BUSY.has(prev.status) && !BUSY.has(task.status)) out.push(task);
  }
  return out;
}

async function collect(task: AgentTask) {
  const changes = await call(commands.agentChanges(task.id, null)).catch(() => []);
  const paths = changes.map((c) => c.path as string);
  if (!paths.length) return;
  const title = taskDisplayTitle(task);
  await executeAction("vcs.changelist.collect", {
    name: changelistName(task),
    paths,
    comment: tx`Changes of the agent session “${title}”.`,
  });
}

export function trackTaskChangelists(): () => void {
  return useAgents.subscribe((state, prev) => {
    if (state.tasks === prev.tasks) return;
    for (const task of endedLocalTurns(prev.tasks, state.tasks)) void collect(task);
  });
}
