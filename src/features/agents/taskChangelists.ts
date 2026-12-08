/**
 * One Commit changelist per agent session working in the project checkout: when a turn ends,
 * the files the session changed move into a changelist named after it (Spec §12). Sessions in
 * a worktree have a checkout of their own and need none.
 */
import type { AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import { executeAction, executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call } from "@/platform/ipc";
import { taskDisplayTitle } from "./model";
import { setAwaitingCommit, useAgents } from "./store";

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

/** A `prepare_commit` request of a session (`McpUiRequest::PrepareCommit`). */
export interface PrepareCommitArg {
  message: string;
  /** Absolute paths; empty: every file the session changed. */
  files: string[];
  agent: { taskId: string; title: string; provider: string };
  /** Answers the tool call; `false` when it already ended (`awaitingUser`). */
  respond: (outcome: object) => Promise<boolean>;
}

/** The latest `prepare_commit` of each session, counted. */
const preparations = new Map<string, number>();

/** What the agent is told in its next message when the user acted after the tool call ended. */
export function lateOutcomeText(outcome: Record<string, unknown>): string {
  const json = JSON.stringify(outcome, null, 2);
  switch (outcome.outcome) {
    case "committed":
      return `The user committed the commit you prepared (prepare_commit outcome):\n${json}`;
    case "declined":
      return `The user declined the commit you prepared (prepare_commit outcome):\n${json}`;
    default:
      return `The commit checks failed for the commit you prepared (prepare_commit outcome):\n${json}`;
  }
}

/**
 * Fills the commit interface for a session's `prepare_commit`: its files go into its changelist.
 * Until the user commits or declines, the session waits for them (the task list, the title-bar
 * widget). An outcome that comes after the tool call ended is sent to the session as its next message.
 */
export async function prepareCommitForTask(arg: PrepareCommitArg): Promise<void> {
  const { taskId } = arg.agent;
  const generation = (preparations.get(taskId) ?? 0) + 1;
  preparations.set(taskId, generation);
  const task = useAgents.getState().tasks.get(taskId);
  let paths = arg.files;
  if (!paths.length) {
    const changes = await call(commands.agentChanges(taskId, null)).catch(() => []);
    paths = changes.map((c) => c.path as string);
  }
  if (!paths.length) throw new Error("The session changed no files: name the files to commit");
  const title = task ? taskDisplayTitle(task) : arg.agent.title;
  setAwaitingCommit(taskId, true);
  try {
    await executeActionOrThrow("vcs.prepareAgentCommit", {
      provider: arg.agent.provider,
      changelist: task ? changelistName(task) : arg.agent.title,
      comment: tx`Changes of the agent session “${title}”.`,
      paths,
      message: arg.message,
      onOutcome: (outcome: Record<string, unknown>) => {
        // Replaced by the session's own newer preparation: that one waits now, and the session knows.
        const superseded = preparations.get(taskId) !== generation;
        if (!superseded) setAwaitingCommit(taskId, false);
        void arg.respond(outcome).then((answered) => {
          if (answered || superseded) return;
          void call(commands.agentPrompt(taskId, { text: lateOutcomeText(outcome), files: [], images: [] }, false));
        });
      },
    });
  } catch (error) {
    setAwaitingCommit(taskId, false);
    throw error;
  }
}
