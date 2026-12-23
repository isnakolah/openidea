import { describe, expect, it } from "vitest";
import { tx } from "@/platform/i18n";
import type { PullRequest } from "@/platform/ipc";
import { approvalsMissing, buildOf, buildWords, pullRequestLine, pullRequestState } from "./pullRequest";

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

describe("a pull request beside its task", () => {
  it("says how many approvals it takes only when that is known", () => {
    expect(pullRequestState(pr({ approvals: 1, required: 2, threads: 1 }), tx)).toBe("1 of 2 approvals, 1 comment");
    expect(pullRequestState(pr({ approvals: 1, required: null, threads: 2 }), tx)).toBe("1 approval, 2 comments");
    expect(pullRequestState(pr({ approvals: 0 }), tx)).toBe("No approvals");
    expect(pullRequestLine(pr({ approvals: 1, required: 2 }), tx)).toBe("PR 8768 · 1 of 2 approvals");
    const wanted = [{}, { required: null }, { required: 0 }, { required: 2, approvals: 1 }];
    expect(wanted.map((o) => approvalsMissing(pr(o)))).toEqual([null, null, 0, 1]);
  });

  it("says what was voted against it, and how it ended", () => {
    expect(pullRequestState(pr({ approvals: 1, rejections: 1, required: 2 }), tx)).toBe("Changes asked for");
    expect(pullRequestState(pr({ state: "merged", approvals: 2, required: 2, threads: 1 }), tx)).toBe(
      "Merged, 2 approvals",
    );
    expect(pullRequestState(pr({ state: "merged" }), tx)).toBe("Merged");
    expect(pullRequestState(pr({ state: "abandoned", approvals: 1 }), tx)).toBe("Abandoned");
  });

  it("knows its build from its state, else from the words an older host sends", () => {
    expect(buildOf(pr({ build: "failed", checks: "build running" }))).toBe("failed");
    const said = ["Validation passed", "Validation failed", "build running", null];
    expect(said.map((checks) => buildOf(pr({ checks })))).toEqual(["passed", "failed", "running", null]);
    expect(buildWords(pr({ checks: "build running" }), tx)).toBe("Build running");
    expect(buildWords(pr({ build: "passed" }), tx)).toBe("Passed");
    expect(buildWords(pr(), tx)).toBeNull();
  });
});
