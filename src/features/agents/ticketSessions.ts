/**
 * Publishes the sessions of each ticket (grouped under it, else on a branch that names it) to
 * `useTicketSessions`, which the Jira ticket tab lists in its side column.
 */
import type { AgentTask } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { useTicketSessions, type TicketSession } from "@/workbench/contributions";
import { branchTicket, sessionStages, stageProgress, ticketOf } from "./sessions/workflowModel";
import { useAgents } from "./store";

type Workflow = ReturnType<typeof useProjectWorkflow.getState>["workflow"];

export function ticketSessions(tasks: Iterable<AgentTask>, workflow: Workflow): Map<string, TicketSession[]> {
  const out = new Map<string, TicketSession[]>();
  for (const task of tasks) {
    const key = ticketOf(task) ?? branchTicket(task);
    if (!key) continue;
    const progress = workflow
      ? stageProgress(task.workflow, sessionStages(workflow, task.workflow?.tag ?? null))
      : null;
    const pr = task.workflow?.pr;
    const session: TicketSession = {
      id: task.id,
      title: task.title,
      tag: task.workflow?.tag ?? null,
      stage: progress?.label ?? null,
      progress: progress ? `${progress.index}/${progress.total}` : null,
      branch: task.branch ?? null,
      pr: pr ? { id: pr.id, url: pr.url } : null,
      updatedMs: task.updatedMs ?? task.createdMs ?? 0,
    };
    out.set(key, [...(out.get(key) ?? []), session]);
  }
  for (const list of out.values()) list.sort((a, b) => b.updatedMs - a.updatedMs);
  return out;
}

/** Keeps `useTicketSessions` up to date while the feature is active. */
export function publishTicketSessions(): () => void {
  let lastTasks: unknown = null;
  let lastWorkflow: unknown = null;
  const update = () => {
    const tasks = useAgents.getState().tasks;
    const workflow = useProjectWorkflow.getState().workflow;
    if (tasks === lastTasks && workflow === lastWorkflow) return;
    lastTasks = tasks;
    lastWorkflow = workflow;
    useTicketSessions.setState({ byTicket: ticketSessions(tasks.values(), workflow) });
  };
  update();
  const offAgents = useAgents.subscribe(update);
  const offWorkflow = useProjectWorkflow.subscribe(update);
  return () => {
    offAgents();
    offWorkflow();
    useTicketSessions.setState({ byTicket: new Map() });
  };
}
