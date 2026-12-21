/**
 * `prepare_push` of a session: the Push dialog opens filled in and the user presses Push. Until
 * the user pushes or closes it, the session waits for them (the task list, the title-bar widget).
 * An outcome that comes after the tool call ended is sent to the session as its next message.
 */
import { commands } from "@/bindings";
import { executeActionOrThrow } from "@/platform/actions";
import { call } from "@/platform/ipc";
import { untilStep } from "./follow/controller";
import { setAwaitingPush } from "./store";

/** A `prepare_push` request of a session (`McpUiRequest::PreparePush`). */
export interface PreparePushArg {
  repo: string | null;
  remote: string | null;
  branch: string | null;
  agent: { taskId: string; title: string; provider: string };
  /** Answers the tool call; `false` when it already ended (`awaitingUser`). */
  respond: (outcome: object) => Promise<boolean>;
}

/** The latest `prepare_push` of each session, counted. */
const preparations = new Map<string, number>();

/** What the agent is told in its next message when the user acted after the tool call ended. */
export function latePushText(outcome: Record<string, unknown>): string {
  const json = JSON.stringify(outcome, null, 2);
  switch (outcome.outcome) {
    case "pushed":
      return `The user pushed the push you prepared (prepare_push outcome):\n${json}`;
    case "failed":
      return `The push you prepared failed; the IDE showed the user why (prepare_push outcome):\n${json}`;
    default:
      return `The user closed the Push dialog without pushing (prepare_push outcome):\n${json}`;
  }
}

export async function preparePushForTask(arg: PreparePushArg): Promise<void> {
  const { taskId } = arg.agent;
  const generation = (preparations.get(taskId) ?? 0) + 1;
  preparations.set(taskId, generation);
  setAwaitingPush(taskId, true);
  // The Push dialog covers the window: not over a step the user still reads.
  await untilStep(taskId, "push");
  if (preparations.get(taskId) !== generation) return;
  try {
    await executeActionOrThrow("vcs.prepareAgentPush", {
      repo: arg.repo,
      remote: arg.remote,
      branch: arg.branch,
      onOutcome: (outcome: Record<string, unknown>) => {
        // Replaced by the session's own newer preparation: that one waits now, and the session knows.
        const superseded = preparations.get(taskId) !== generation;
        if (!superseded) setAwaitingPush(taskId, false);
        void arg.respond(outcome).then((answered) => {
          if (answered || superseded) return;
          void call(commands.agentPrompt(taskId, { text: latePushText(outcome), files: [], images: [] }, false));
        });
      },
    });
  } catch (error) {
    setAwaitingPush(taskId, false);
    throw error;
  }
}
