/** How a task's pull request reads on its card and page. */
import type { tx as Tx } from "@/platform/i18n";
import type { PullRequest } from "@/platform/ipc";

/** "PR 8768 · 1 approval · build running"; what is settled says only that. */
export function pullRequestLine(pr: PullRequest, tx: typeof Tx): string {
  const parts = [tx`PR ${pr.id}`];
  if (pr.state === "merged") return [...parts, tx("merged")].join(" · ");
  if (pr.state === "abandoned") return [...parts, tx("abandoned")].join(" · ");
  if (pr.rejections > 0) parts.push(pr.rejections === 1 ? tx("1 rejection") : tx`${pr.rejections} rejections`);
  parts.push(
    pr.approvals === 0 ? tx("no approvals") : pr.approvals === 1 ? tx("1 approval") : tx`${pr.approvals} approvals`,
  );
  if (pr.threads > 0) parts.push(pr.threads === 1 ? tx("1 open comment") : tx`${pr.threads} open comments`);
  if (pr.checks) parts.push(pr.checks);
  return parts.join(" · ");
}
