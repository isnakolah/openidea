/**
 * What commands an agent ran changed outside the Commit window (a commit, a branch moved, a push)
 * or outside the IDE's edit tools (Claude Code's own configuration): the IDE detects it, tells the
 * agent, marks the call in the session, and tells the user here. Nothing is reverted.
 */
import type { AgentGitChange, IdeEvent } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { onIdeEvent } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { notifications } from "@/workbench/contributions";

const short = (id: string) => id.slice(0, 7);

/** The notification's title for `change`, and the commit "Show in Log" selects, if any. */
export function outsideCommitNotice(agent: string, change: AgentGitChange): { title: string; commit: string | null } {
  switch (change.kind) {
    case "branch":
      if (!change.to)
        return { title: tx`${agent} deleted branch ${change.name} outside the Commit window`, commit: null };
      return {
        title: change.from
          ? tx`${agent} moved branch ${change.name} outside the Commit window: ${short(change.to)}`
          : tx`${agent} created branch ${change.name} outside the Commit window: ${short(change.to)}`,
        commit: change.to,
      };
    case "commit":
      return {
        title: tx`${agent} made commit ${short(change.commit)} outside the Commit window`,
        commit: change.commit,
      };
    case "tag":
      return change.to
        ? {
            title: tx`${agent} set tag ${change.name} outside the Commit window: ${short(change.to)}`,
            commit: change.to,
          }
        : { title: tx`${agent} deleted tag ${change.name} outside the Commit window`, commit: null };
    case "push":
      return {
        title: tx`${agent} pushed ${short(change.commit)} to ${change.remoteRef} outside the Commit window`,
        commit: change.commit,
      };
    case "config":
      return {
        title: tx`${agent} changed its own configuration ${basename(change.path)} outside the IDE`,
        commit: null,
      };
  }
}

function notify(event: Extract<IdeEvent, { type: "agentOutsideCommit" }>) {
  for (const change of event.changes) {
    const { title, commit } = outsideCommitNotice(event.provider, change);
    notifications().notify({
      level: "warning",
      title,
      body: tx`Nothing was reverted. ${event.provider} was told this is not allowed.`,
      actions: commit ? [{ label: "Show in Git Log", run: () => void executeAction("vcs.showCommit", commit) }] : [],
      sticky: true,
      group: "vcs",
      key: `agent-outside-commit:${event.taskId}:${change.kind}:${title}`,
    });
  }
}

/** Shows a notification for every change an agent's commands made outside the Commit window. */
export function watchOutsideCommits(): () => void {
  return onIdeEvent("agentOutsideCommit", notify);
}
