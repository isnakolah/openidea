import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { taskDisplayTitle } from "../model";
import { sessionStages, ticketOf, workflowTitle } from "../sessions/workflowModel";
import { useAgents } from "../store";

/** The PR was merged: the conversation has a "PR completed" card the agent did not dismiss. */
const completed = (task: string) => (s: ReturnType<typeof useAgents.getState>) =>
  !!s.entries.get(task)?.some((e) => e.type === "card" && e.card.kind === "completed" && e.card.state !== "dismissed");

/** Whether session `task`'s pull request was merged, as its conversation shows. */
export const useMerged = (task: string | undefined | null): boolean => useAgents(completed(task ?? ""));

/** The session's title as the header and the title bar show it: with its ticket and stage in a workflow project. */
export function useWorkflowTitle(task: AgentTask | undefined | null): string {
  useTx();
  const workflow = useProjectWorkflow((s) => s.workflow);
  const done = useMerged(task?.id);
  if (!task) return "";
  const title = taskDisplayTitle(task);
  if (!workflow) return title;
  return workflowTitle(title, ticketOf(task), sessionStages(workflow, task.workflow?.tag ?? null), task.workflow, done);
}
