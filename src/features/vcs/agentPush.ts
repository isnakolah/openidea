/**
 * A push an agent session prepared (`prepare_push`): the Push dialog opened for its repository,
 * branch and remote. The user presses Push or closes the dialog; the agent never pushes itself.
 */
import { showPushDialog } from "./remoteUi";
import { currentRepoRoot } from "./store";

/** What the agent hears back; the backend's `prepare_push` outcomes. */
export type AgentPushOutcome =
  | { outcome: "pushed"; detail: string }
  | { outcome: "failed"; detail: string }
  | { outcome: "declined" };

export interface AgentPushRequest {
  /** Repository root; `null`: the selected one. */
  repo: string | null;
  remote: string | null;
  /** Local branch; `null`: the current one. */
  branch: string | null;
  onOutcome: (outcome: AgentPushOutcome) => void;
}

/** Opens the Push dialog filled in for the agent; throws when there is nothing to open it for. */
export async function prepareAgentPush(request: AgentPushRequest): Promise<void> {
  const repo = request.repo ?? currentRepoRoot();
  if (!repo) throw new Error("The project has no repository to push");
  const opened = await showPushDialog({
    repositories: [repo],
    ...(request.branch ? { branch: request.branch } : {}),
    ...(request.remote ? { remote: request.remote } : {}),
    outcome: {
      pushed: (ok, detail) => request.onOutcome({ outcome: ok ? "pushed" : "failed", detail }),
      closed: () => request.onOutcome({ outcome: "declined" }),
    },
  });
  if (!opened) throw new Error("The Push dialog did not open");
}
