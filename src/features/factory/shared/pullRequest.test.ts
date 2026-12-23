import { describe, expect, it } from "vitest";
import { tx } from "@/platform/i18n";
import type { PullRequest } from "@/platform/ipc";
import { pullRequestLine } from "./pullRequest";

const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  provider: "azureDevOps",
  id: 8768,
  url: null,
  title: "[CRT-722] Clearer declined-card message",
  source: "fix/CRT-722-declined-card-message",
  target: "main",
  state: "open",
  approvals: 0,
  rejections: 0,
  checks: null,
  threads: 0,
  candidate: "A",
  pushed: "4f1c2ab",
  mergeCommit: null,
  openedMs: 0,
  checkedMs: null,
  ...over,
});

describe("a pull request's line", () => {
  it("says its votes, open comments and checks", () => {
    expect(pullRequestLine(pr({ approvals: 1, checks: "build running" }), tx)).toBe(
      "PR 8768 · 1 approval · build running",
    );
    expect(pullRequestLine(pr({ rejections: 1, approvals: 2, threads: 3 }), tx)).toBe(
      "PR 8768 · 1 rejection · 2 approvals · 3 open comments",
    );
    expect(pullRequestLine(pr(), tx)).toBe("PR 8768 · no approvals");
  });

  it("says only that it is settled", () => {
    expect(pullRequestLine(pr({ state: "merged", approvals: 2 }), tx)).toBe("PR 8768 · merged");
    expect(pullRequestLine(pr({ state: "abandoned" }), tx)).toBe("PR 8768 · abandoned");
  });
});
