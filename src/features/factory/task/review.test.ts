import { describe, expect, it, vi } from "vitest";
import { tx } from "@/platform/i18n";
import type { PullRequestReview, PullRequestThread } from "@/platform/ipc";
import { draftedReview, reviewed, sentReview } from "../sample/review";
import { mergeOf, placeIn, pullRequestIn, standing, threadCard } from "./review";

const drafted = draftedReview().review!;
const sent = sentReview().review!;
const resolved = (r: PullRequestReview): PullRequestReview => ({
  ...r,
  threads: r.threads.map((t): PullRequestThread => ({ ...t, state: "resolved" })),
});

describe("what the merge waits for", () => {
  it("counts the person's own missing approval before they vote", () => {
    const merge = mergeOf(drafted, tx);
    expect(merge).toMatchObject({ ready: false, headline: "1 approval missing", approvals: { given: 1, needed: 2 } });
    expect(merge.rows.map((r) => [r.id, r.value, r.ok])).toEqual([
      ["build", "Validation has passed", true],
      ["workItem", "CRT-752 linked", true],
      ["approvals", "1 of 2", false],
      ["comments", "None open", true],
    ]);
  });

  it("waits for the open comments next, and is ready once they are resolved", () => {
    expect(mergeOf(sent, tx)).toMatchObject({ ready: false, headline: "3 comments open" });
    const own = sent.threads.filter((t) => t.comments[0]!.me);
    const one = { ...sent, threads: sent.threads.map((t) => (t === own[0] ? t : { ...t, state: "closed" as const })) };
    expect(mergeOf(one, tx).headline).toBe("1 comment open");
    expect(mergeOf(resolved(sent), tx)).toMatchObject({ ready: true, headline: "Ready" });
  });

  it("is not ready while a build fails, no ticket is linked or somebody rejects it", () => {
    const done = resolved(sent);
    expect(mergeOf({ ...done, build: { name: "Validation", state: "failed" } }, tx).headline).toBe("Build failed");
    expect(mergeOf({ ...done, workItem: { name: "", state: "failed" } }, tx).headline).toBe("No work item linked");
    const reviewers = done.reviewers.map((r) => ({ ...r, vote: "reject" as const }));
    expect(mergeOf({ ...done, reviewers }, tx)).toMatchObject({ ready: false, headline: "Rejected" });
  });

  it("asks for nothing a repository without policies does not ask for", () => {
    const free = { ...drafted, approvalsNeeded: 0, reviewers: [], build: null, workItem: null };
    const merge = mergeOf(free, tx);
    expect(merge.ready).toBe(true);
    expect(merge.rows.map((r) => r.value)).toEqual(["None needed", "None open"]);
  });
});

describe("a thread as a card", () => {
  const does = {
    openFile: vi.fn(),
    openUrl: vi.fn(),
    copy: vi.fn(),
    reply: vi.fn(),
    setState: vi.fn(),
    askLead: vi.fn(),
  };
  const [ida, first, second] = sent.threads as [PullRequestThread, PullRequestThread, PullRequestThread];

  it("says who has to answer", () => {
    expect(threadCard(sent, first, does, tx)).toMatchObject({
      author: "You",
      tag: { label: "Must fix", tone: "bad" },
      state: { label: "Replied to you", tone: "info" },
      file: { path: "src/Menu/MenuService.cs", line: 41 },
      replies: [{ author: "Noor Bakr" }],
    });
    const waits = threadCard(sent, second, does, tx);
    expect(waits.state.label).toBe("Waits for the author");
    expect([waits.reply, waits.askLead]).toEqual([undefined, undefined]);
    expect(threadCard(sent, { ...ida, state: "active" }, does, tx).state.label).toBe("From another reviewer");
  });

  it("is resolved and opened again", () => {
    threadCard(sent, first, does, tx).resolve!();
    expect(does.setState).toHaveBeenLastCalledWith(first.id, "resolved");
    const closed = threadCard(sent, { ...first, state: "resolved" }, does, tx);
    expect([closed.state.label, closed.resolve]).toEqual(["Resolved", undefined]);
    closed.reopen!();
    expect(does.setState).toHaveBeenLastCalledWith(first.id, "active");
    expect(closed.more!.filter((m) => m.checked).map((m) => m.id)).toEqual(["resolved"]);
  });
});

it("reads a file with its line, and a pull request's number", () => {
  expect(placeIn("src/Menu.cs:41")).toEqual({ path: "src/Menu.cs", line: 40 });
  expect(placeIn("src\\Menu.cs")).toEqual({ path: "src/Menu.cs", line: null });
  expect(placeIn("  ")).toEqual({ path: null, line: null });
  expect([pullRequestIn(" 8790 "), pullRequestIn("!8790"), pullRequestIn("menu"), pullRequestIn("0")]).toEqual([
    8790,
    8790,
    null,
    null,
  ]);
  expect(pullRequestIn("https://dev.azure.com/a/b/_git/c/pullrequest/8790?_a=files")).toBe(8790);
});

it("names where the review stands", () => {
  expect([standing(drafted), standing(sent), standing({ ...sent, state: "merged" })]).toEqual([
    "Comments drafted",
    "Sent",
    "Merged",
  ]);
});

it("the sample sends only what is kept", () => {
  const all = reviewed(draftedReview(), { type: "sendReview", task: 61 })!.review!;
  expect(all.findings.map((f) => f.thread !== null)).toEqual([true, true, true, false]);
});
