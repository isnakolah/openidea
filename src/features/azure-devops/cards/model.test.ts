import { describe, expect, it } from "vitest";
import type { WorkflowCard } from "@/bindings";
import type { AdoReviewer } from "@/platform/ipc";
import {
  absolutePath,
  cardPrId,
  fileRefLabel,
  parseVote,
  planCommits,
  prDescription,
  repoRelative,
  reviewSummary,
  sortedReviewers,
  voteText,
  wordTone,
} from "./model";

const reviewer = (name: string, vote: number, isRequired = false, isContainer = false): AdoReviewer => ({
  identity: { id: name, displayName: name, uniqueName: "" },
  vote,
  isRequired,
  hasDeclined: false,
  isContainer,
});

describe("votes", () => {
  it("names votes", () => {
    expect(voteText(10)).toBe("Approved");
    expect(voteText(5)).toBe("Approved with suggestions");
    expect(voteText(0)).toBe("No vote yet");
    expect(voteText(-5)).toBe("Waiting for the author");
    expect(voteText(-10)).toBe("Rejected");
  });

  it("reads the agent's vote words", () => {
    expect(parseVote("approve")).toBe(10);
    expect(parseVote("Approve with suggestions")).toBe(5);
    expect(parseVote("wait for author")).toBe(-5);
    expect(parseVote("reject")).toBe(-10);
    expect(parseVote("-5")).toBe(-5);
    expect(parseVote("7")).toBeNull();
    expect(parseVote(undefined)).toBeNull();
  });

  it("lists people, required ones first", () => {
    const sorted = sortedReviewers([reviewer("Zoe", 0), reviewer("Team", 10, true, true), reviewer("Ann", 5, true)]);
    expect(sorted.map((r) => r.identity.displayName)).toEqual(["Ann", "Zoe"]);
  });
});

describe("cards", () => {
  it("finds the pull request of a card", () => {
    expect(cardPrId({ title: null, data: { pr: { provider: "azureDevOps", id: "8768", url: "" } } })).toBe(8768);
    expect(cardPrId({ title: "Your review of PR 8800", data: {} })).toBe(8800);
    expect(cardPrId({ title: "Review !8801", data: null })).toBe(8801);
    expect(cardPrId({ title: "Review", data: {} })).toBeNull();
  });

  it("resolves file references against the session folder and the repository", () => {
    expect(absolutePath("/w/repo", "src/a.cs")).toBe("/w/repo/src/a.cs");
    expect(absolutePath("/w/repo/", "./src/a.cs")).toBe("/w/repo/src/a.cs");
    expect(absolutePath("/w/repo", "/abs/a.cs")).toBe("/abs/a.cs");
    expect(repoRelative("/w/repo", "/w/repo/sub", "a.cs")).toBe("sub/a.cs");
    expect(repoRelative("/w/repo", "/w/other", "a.cs")).toBeNull();
    expect(fileRefLabel({ path: "src/x/ScopeExtensions.cs", line: 492 })).toBe("ScopeExtensions.cs:492");
    expect(fileRefLabel({ path: "a.cs" })).toBe("a.cs");
  });

  it("counts what a review posts", () => {
    const comments = [
      { id: "1", file: { path: "a", line: 1 }, text: "x" },
      { id: "2", file: { path: "b", line: 2 }, text: "  " },
    ];
    expect(reviewSummary(" ok ", comments, 10)).toEqual({ overall: 1, lines: 1, vote: true });
    expect(reviewSummary("", [], null)).toEqual({ overall: 0, lines: 0, vote: false });
  });

  it("writes the description from the sections that have text", () => {
    expect(
      prDescription([
        { heading: "Why", text: "Because." },
        { heading: "Pre-review", text: " " },
        { heading: "How to verify", text: "Run it." },
      ]),
    ).toBe("## Why\n\nBecause.\n\n## How to verify\n\nRun it.");
  });

  it("reads tones from words", () => {
    expect(wordTone("approved")).toBe("good");
    expect(wordTone("Rejected")).toBe("bad");
    expect(wordTone("queued")).toBe("pending");
    expect(wordTone("not read")).toBe("neutral");
  });
});

describe("planned commits", () => {
  const card = (data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard => ({
    id: "c",
    kind: "commits",
    state: "active",
    data,
    ...patch,
  });

  it("split the changed files into the commits card's planned commits", () => {
    const cards = [
      card({
        commits: [
          { sha: "abc", subject: "Made already", files: ["a.cs"] },
          { subject: "Add the table", body: "Why", files: ["db/T.sql", "/repo/db/M.cs"] },
          { subject: "Nothing changed here", files: ["gone.cs"] },
          { subject: "Use it", files: ["src/U.cs"] },
        ],
      }),
    ];
    const plan = planCommits(cards, "/repo", ["/repo/db/T.sql", "/repo/db/M.cs", "/repo/src/U.cs", "/repo/x.md"]);
    expect(plan).toEqual({
      commits: [
        { message: "Add the table\n\nWhy", files: ["/repo/db/T.sql", "/repo/db/M.cs"] },
        { message: "Use it", files: ["/repo/src/U.cs"] },
      ],
      rest: ["/repo/x.md"],
    });
  });

  it("have no plan without a card that lists files of commits not made", () => {
    expect(planCommits([], "/repo", ["/repo/a"])).toBeNull();
    expect(planCommits([card({ commits: [{ subject: "S", files: 2 }] })], "/repo", ["/repo/a"])).toBeNull();
    expect(
      planCommits([card({ commits: [{ subject: "S", files: ["a"] }] }, { state: "dismissed" })], "/repo", ["/repo/a"]),
    ).toBeNull();
  });
});
