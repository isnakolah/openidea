/** How a task's pull request reads on its card and page. */
import { t, type tx as Tx } from "@/platform/i18n";
import type { BuildState, PullRequest } from "@/platform/ipc";
import { capital } from "./format";
import { worded } from "./hostWords";

/** Approvals the target branch still asks for; `null` when nobody could say how many it wants. */
export const approvalsMissing = ({ required, approvals }: PullRequest): number | null =>
  required == null ? null : Math.max(0, required - approvals);

/** "1 of 2 approvals" where it is known how many it takes, else "1 approval". */
function approvalsIn({ required, approvals }: PullRequest, tx: typeof Tx): string {
  if (required) return tx`${approvals} of ${required} approvals`;
  return approvals === 0 ? tx("no approvals") : t("factory.details.approvals", { count: approvals });
}

/** Under its number, beside the task: "1 of 2 approvals, 1 comment", "Merged, 2 approvals". */
export function pullRequestState(pr: PullRequest, tx: typeof Tx): string {
  if (pr.state === "abandoned") return tx("Abandoned");
  if (pr.state === "merged") {
    const approvals = t("factory.details.approvals", { count: pr.approvals });
    return pr.approvals > 0 ? tx`Merged, ${approvals}` : tx("Merged");
  }
  const votes = pr.rejections > 0 ? tx("Changes asked for") : capital(approvalsIn(pr, tx));
  const comments = t("factory.details.comments", { count: pr.threads });
  return pr.threads > 0 ? tx`${votes}, ${comments}` : votes;
}

/** How its build stands; a host from before it says so has only the words, which end with the outcome. */
export function buildOf({ build, checks }: PullRequest): BuildState | null {
  if (build) return build;
  if (!checks) return null;
  return checks.endsWith("passed") ? "passed" : checks.endsWith("failed") ? "failed" : "running";
}

const BUILD: Record<BuildState, string> = { running: "Running", passed: "Passed", failed: "Failed" };

/** "Validation passed", or only how it stands. `null`: nothing is known of a build. */
export function buildWords(pr: PullRequest, tx: typeof Tx): string | null {
  if (pr.checks) return capital(worded(pr.checks));
  const state = buildOf(pr);
  return state && tx(BUILD[state]);
}

/** "PR 8768 · 1 approval · build running"; what is settled says only that. */
export function pullRequestLine(pr: PullRequest, tx: typeof Tx): string {
  const parts = [tx`PR ${pr.id}`];
  if (pr.state === "merged") return [...parts, tx("merged")].join(" · ");
  if (pr.state === "abandoned") return [...parts, tx("abandoned")].join(" · ");
  if (pr.rejections > 0) parts.push(pr.rejections === 1 ? tx("1 rejection") : tx`${pr.rejections} rejections`);
  parts.push(approvalsIn(pr, tx));
  if (pr.threads > 0) parts.push(pr.threads === 1 ? tx("1 open comment") : tx`${pr.threads} open comments`);
  if (pr.checks) parts.push(pr.checks);
  return parts.join(" · ");
}
