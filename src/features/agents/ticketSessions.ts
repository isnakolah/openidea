/**
 * Publishes the sessions of each ticket (grouped under it, else on a branch that names it) to
 * `useTicketSessions`, which the Jira ticket tab lists in its side column.
 */
import type { AgentTask } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { useTicketSessions, type TicketSession } from "@/workbench/contributions";
import { prThreadsKey, refreshPrThreads, usePrThreads } from "./sessions/prThreads";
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
    const threads = pr ? usePrThreads.getState().byPr.get(prThreadsKey(pr)) : undefined;
    const session: TicketSession = {
      id: task.id,
      title: task.title,
      tag: task.workflow?.tag ?? null,
      stage: progress?.label ?? null,
      progress: progress ? `${progress.index}/${progress.total}` : null,
      branch: task.branch ?? null,
      pr: pr ? { id: pr.id, url: pr.url } : null,
      openThreads: threads?.open ?? null,
      openThread: threads?.first ?? null,
      updatedMs: task.updatedMs ?? task.createdMs ?? 0,
    };
    out.set(key, [...(out.get(key) ?? []), session]);
  }
  for (const list of out.values()) list.sort((a, b) => b.updatedMs - a.updatedMs);
  return out;
}

/**
 * Keeps `useTicketSessions` up to date while the feature is active; reads the open threads of a
 * session's pull request the first time it is seen.
 */
export function publishTicketSessions(): () => void {
  let lastTasks: unknown = null;
  let lastWorkflow: unknown = null;
  let lastThreads: unknown = null;
  const asked = new Set<string>();
  const update = () => {
    const tasks = useAgents.getState().tasks;
    const workflow = useProjectWorkflow.getState().workflow;
    const threads = usePrThreads.getState().byPr;
    if (tasks === lastTasks && workflow === lastWorkflow && threads === lastThreads) return;
    lastTasks = tasks;
    lastWorkflow = workflow;
    lastThreads = threads;
    useTicketSessions.setState({ byTicket: ticketSessions(tasks.values(), workflow) });
    const unread = [...tasks.values()].filter((t) => {
      const pr = t.workflow?.pr;
      if (!pr || asked.has(prThreadsKey(pr))) return false;
      asked.add(prThreadsKey(pr));
      return true;
    });
    if (unread.length) void refreshPrThreads(unread);
  };
  update();
  const offAgents = useAgents.subscribe(update);
  const offWorkflow = useProjectWorkflow.subscribe(update);
  const offThreads = usePrThreads.subscribe(update);
  return () => {
    offAgents();
    offWorkflow();
    offThreads();
    useTicketSessions.setState({ byTicket: new Map() });
  };
}
