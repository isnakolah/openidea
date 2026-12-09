/** Pushes a repository's current branch without the Push dialog (a workflow card's Commit and Push). */
import { call, commands } from "@/platform/ipc";
import type { PushCurrentBranchArgs } from "@/workbench/contributions";
import { runRemote } from "./ops";

/** Runs the push with the usual progress, console output and notifications; sets the upstream when missing. */
export async function pushCurrentBranch({ repo, onDone }: PushCurrentBranchArgs): Promise<void> {
  let pushed = false;
  try {
    const info = await call(commands.vcsBranchInfo(repo));
    if (!info.head) throw new Error("HEAD is detached: there is no branch to push");
    const setUpstream = !info.upstream && !info.upstreamTracking;
    pushed = await runRemote({ op: "push", force_with_lease: false, set_upstream: setUpstream }, info.head, [repo]);
  } finally {
    onDone?.(pushed);
  }
}
