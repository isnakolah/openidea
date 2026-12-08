/**
 * Remove Worktree…: deletes a session's worktree folder and keeps the session, listed under
 * "Worktree removed" to resume later. The branch goes too only when its target has every
 * commit on it; the dialog says which before anything happens.
 */
import { commands, type AgentTask, type AgentWorkStatus } from "@/bindings";
import { tx } from "@/platform/i18n";
import { call } from "@/platform/ipc";
import { ask, showError } from "@/workbench/messages";
import { notifications } from "@/workbench/contributions";
import { isBusy, taskDisplayTitle } from "../model";
import { refreshWorkStatus } from "./sessionsState";

/** Whether `task` has a worktree folder of its own that can be removed now. */
export function canRemoveWorktree(task: AgentTask, status: AgentWorkStatus | undefined): boolean {
  return task.isolation === "worktree" && !status?.worktreeRemoved && !isBusy(task.status);
}

/** What happens to the branch, in the dialog's words. */
export function branchFate(task: AgentTask, status: AgentWorkStatus): string {
  const branch = task.branch ?? "";
  const target = status.target ?? "main";
  if (!status.branchExists) return tx`Its branch ${branch} is already gone.`;
  if (status.unmerged === 0) return tx`Its branch ${branch} is fully merged into ${target}, so it is deleted too.`;
  return status.unmerged === 1
    ? tx`Its branch ${branch} is kept: 1 commit is not merged into ${target}.`
    : tx`Its branch ${branch} is kept: ${status.unmerged} commits are not merged into ${target}.`;
}

export async function removeWorktree(task: AgentTask): Promise<void> {
  const [status] = await call(commands.agentWorkStatus([task.id])).catch(() => [] as AgentWorkStatus[]);
  if (!status || !canRemoveWorktree(task, status)) return;
  const dirty = status.uncommitted;
  const lines = [
    tx("The folder is deleted. The chat stays in Sessions, to resume or read later."),
    branchFate(task, status),
  ];
  if (dirty > 0 && status.branchExists)
    lines.push(
      dirty === 1
        ? tx("1 changed file is not committed: commit it to the branch first, or it is lost with the folder.")
        : tx`${dirty} changed files are not committed: commit them to the branch first, or they are lost with the folder.`,
    );
  const title = taskDisplayTitle(task);
  const r = await ask({
    title: tx`Remove the worktree of “${title}”?`,
    body: lines.join("\n\n"),
    icon: "warning",
    buttons: [{ id: "remove", label: tx("Remove Worktree"), primary: true }],
    checkbox:
      dirty > 0 && status.branchExists
        ? dirty === 1
          ? tx("Commit the 1 file to the branch first")
          : tx`Commit the ${dirty} files to the branch first`
        : undefined,
    checked: dirty > 0,
  });
  if (r.button !== "remove") return;
  try {
    const deleted = await call(commands.agentRemoveWorktree(task.id, dirty > 0 && r.checked));
    notifications().notify({
      level: "info",
      group: "vcs",
      userInitiated: true,
      title: deleted
        ? tx`Removed the worktree and branch of “${title}”`
        : tx`Removed the worktree of “${title}”; its branch is kept`,
    });
  } catch (e) {
    await showError(tx("Couldn't remove the worktree"), String(e));
  } finally {
    void refreshWorkStatus();
  }
}
