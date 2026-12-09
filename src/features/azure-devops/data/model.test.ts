import { describe, expect, it } from "vitest";
import type { AdoPrSummary, AdoReviewer } from "@/platform/ipc";
import {
  PAGE_SIZE,
  SCOPES,
  filterPullRequests,
  matchesSearch,
  prTag,
  scopeLabel,
  scopeQuery,
  voteSummary,
} from "./model";

function reviewer(vote: number, extra: Partial<AdoReviewer> = {}): AdoReviewer {
  return {
    identity: { id: `r${vote}`, displayName: `Reviewer ${vote}`, uniqueName: "" },
    vote,
    isRequired: false,
    hasDeclined: false,
    isContainer: false,
    ...extra,
  };
}

function pr(id: number, extra: Partial<AdoPrSummary> = {}): AdoPrSummary {
  return {
    id,
    title: `Pull request ${id}`,
    author: { id: "a", displayName: "Author One", uniqueName: "author.one@example.com" },
    sourceBranch: `feature/${id}`,
    targetBranch: "main",
    status: "active",
    isDraft: false,
    mergeStatus: "succeeded",
    createdAt: "2026-12-03T14:21:07Z",
    closedAt: null,
    reviewers: [],
    labels: [],
    webUrl: `https://dev.azure.com/acme/Web/_git/app/pullrequest/${id}`,
    ...extra,
  };
}

describe("scopes", () => {
  it("lists the tabs in order and maps each to a query", () => {
    expect(SCOPES).toEqual(["mine", "reviewRequested", "active", "completed"]);
    expect(SCOPES.map(scopeLabel)).toEqual(["Mine", "Review requested", "Active", "Completed"]);
    expect(scopeQuery("reviewRequested")).toEqual({ scope: "reviewRequested", skip: 0, top: PAGE_SIZE });
    expect(scopeQuery("completed", 50, 25)).toEqual({ scope: "completed", skip: 50, top: 25 });
  });
});

describe("search", () => {
  const items = [
    pr(8183, { title: "[BE] CRT-511 Add pagination to the scope list", sourceBranch: "feature/CRT-511-pagination" }),
    pr(8170, {
      title: "Lock the data protection name",
      author: { id: "b", displayName: "Reviewer Two", uniqueName: "" },
    }),
    pr(8102, { title: "Bump the Azure SDK", targetBranch: "release/1.2" }),
  ];

  it("keeps everything for an empty search", () => {
    expect(filterPullRequests(items, "  ")).toHaveLength(3);
  });

  it("matches ids written as !id, #id or digits", () => {
    expect(filterPullRequests(items, "!8183").map((p) => p.id)).toEqual([8183]);
    expect(filterPullRequests(items, "#81").map((p) => p.id)).toEqual([8183, 8170, 8102]);
    expect(filterPullRequests(items, "8102").map((p) => p.id)).toEqual([8102]);
  });

  it("matches every word against title, branches and author, ignoring case", () => {
    expect(filterPullRequests(items, "crt-511").map((p) => p.id)).toEqual([8183]);
    expect(filterPullRequests(items, "reviewer two").map((p) => p.id)).toEqual([8170]);
    expect(filterPullRequests(items, "release").map((p) => p.id)).toEqual([8102]);
    expect(filterPullRequests(items, "pagination author").map((p) => p.id)).toEqual([8183]);
    expect(matchesSearch(items[0]!, "pagination missing")).toBe(false);
    expect(filterPullRequests(items, "author.one@example").map((p) => p.id)).toEqual([8183, 8102]);
  });
});

describe("votes and tags", () => {
  it("counts votes and leaves teams out of the pending required reviewers", () => {
    expect(
      voteSummary([
        reviewer(10),
        reviewer(5),
        reviewer(-5),
        reviewer(-10),
        reviewer(0, { isRequired: true }),
        reviewer(0, { isRequired: true, hasDeclined: true }),
        reviewer(0),
      ]),
    ).toEqual({ approved: 1, suggestions: 1, waiting: 1, rejected: 1, requiredPending: 1 });
  });

  it("shows the most important state", () => {
    expect(prTag(pr(1))).toBeNull();
    expect(prTag(pr(1, { isDraft: true, mergeStatus: "conflicts" }))).toBe("draft");
    expect(prTag(pr(1, { mergeStatus: "conflicts" }))).toBe("conflicts");
    expect(prTag(pr(1, { status: "completed", isDraft: true }))).toBe("completed");
    expect(prTag(pr(1, { status: "abandoned" }))).toBe("abandoned");
  });
});
