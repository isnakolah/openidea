import { describe, expect, it } from "vitest";
import { tx } from "@/platform/i18n";
import type { PullRequest } from "@/platform/ipc";
import { suggestedTicket, ticketKey } from "./decide";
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

describe("a ticket's key", () => {
  it("is written as Jira writes it", () => {
    expect(ticketKey(" crt-719 ")).toBe("CRT-719");
    expect(ticketKey("PROJ2-12")).toBe("PROJ2-12");
  });

  it("is refused when it can't be one", () => {
    for (const text of ["", "CRT", "CRT-", "CRT-0", "719", "table plan", "CRT 719"]) expect(ticketKey(text)).toBeNull();
  });

  it("is taken from the factory's suggestion", () => {
    expect(suggestedTicket({ recommendation: "Link CRT-731" })).toBe("CRT-731");
    expect(suggestedTicket({ recommendation: null })).toBe("");
  });
});
