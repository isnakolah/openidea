import { describe, expect, it } from "vitest";
import { tx } from "@/platform/i18n";
import type { FactoryAction, PullRequestReview, PullRequestThread, TaskComment, TaskDetail } from "@/platform/ipc";
import { onComment } from "../sample/comments";
import { draftedReview, followed, reviewed, sentReview } from "../sample/review";
import { tableForTwo } from "../sample/table";
import { viewOf } from "../shared/comments";
import { clock } from "../shared/format";
import { mergeOf, placeIn, pullRequestIn, standing, votedAs } from "./review";

const drafted = draftedReview().review!;
const sent = sentReview().review!;
const resolved = (r: PullRequestReview): PullRequestReview => ({
  ...r,
  threads: r.threads.map((t): PullRequestThread => ({ ...t, state: "resolved" })),
});

describe("what the merge waits for", () => {
  it("counts the person's own missing approval before they vote", () => {
    const merge = mergeOf(drafted, tx, clock);
    expect(merge).toMatchObject({ ready: false, headline: "1 approval missing", approvals: { given: 1, needed: 2 } });
    expect(merge.rows.map((r) => [r.id, r.value, r.ok])).toEqual([
      ["build", "Validation passed, 14:52", true],
      ["workItem", "CRT-752 linked", true],
      ["approvals", "1 of 2", false],
      ["comments", "None of yours open", true],
    ]);
  });

  it("waits for the open comments next, and is ready once they are resolved", () => {
    expect(mergeOf(sent, tx, clock)).toMatchObject({ ready: false, headline: "3 comments open" });
    const own = sent.threads.filter((t) => t.comments[0]!.me);
    const one = { ...sent, threads: sent.threads.map((t) => (t === own[0] ? t : { ...t, state: "closed" as const })) };
    expect(mergeOf(one, tx, clock).headline).toBe("1 comment open");
    // Somebody else's open comment holds the merge as well, with nothing left for the person to do.
    const theirs = mergeOf({ ...sent, threads: sent.threads.filter((t) => !own.includes(t)) }, tx, clock);
    expect(theirs).toMatchObject({ ready: false, headline: "1 comment open" });
    expect(theirs.rows.at(-1)).toMatchObject({ value: "None of yours open", ok: true });
    expect(mergeOf(resolved(sent), tx, clock)).toMatchObject({ ready: true, headline: "Ready" });
  });

  it("is not ready while a build fails, no ticket is linked or somebody rejects it", () => {
    const done = resolved(sent);
    expect(mergeOf({ ...done, build: { name: "Validation", state: "failed", atMs: null } }, tx, clock).headline).toBe(
      "Build failed",
    );
    expect(mergeOf({ ...done, workItem: { name: "", state: "failed", atMs: null } }, tx, clock).headline).toBe(
      "No work item linked",
    );
    const reviewers = done.reviewers.map((r) => ({ ...r, vote: "reject" as const }));
    expect(mergeOf({ ...done, reviewers }, tx, clock)).toMatchObject({ ready: false, headline: "Rejected" });
  });

  it("asks for nothing a repository without policies does not ask for", () => {
    const free = { ...drafted, approvalsNeeded: 0, reviewers: [], threads: [], build: null, workItem: null };
    const merge = mergeOf(free, tx, clock);
    expect(merge.ready).toBe(true);
    expect(merge.rows.map((r) => r.value)).toEqual(["None needed", "None open"]);
  });
});

it("marks a reviewer who waits with an hourglass, and one without a vote with a dash", () => {
  expect(votedAs("waitForAuthor")).toEqual({ label: "Waiting for the author", icon: "hourglass", tone: "warn" });
  expect(votedAs(null)).toEqual({ label: "No vote yet", icon: "minus", tone: "muted" });
});

describe("a thread as a card", () => {
  const detail = sentReview();
  const [ida, first, second] = detail.comments as [TaskComment, TaskComment, TaskComment];
  const card = (c: TaskComment) => viewOf(detail, c, tableForTwo().members, false, false);

  it("is a comment of the card, under the pull request that is reviewed", () => {
    expect(detail.comments!.map((c) => [c.id, c.source, c.own])).toEqual([
      ["pr:8790:301:1", "pullRequest", false],
      ["pr:8790:311:1", "pullRequest", true],
      ["pr:8790:312:1", "pullRequest", true],
      ["pr:8790:313:1", "pullRequest", true],
    ]);
    expect(card(first).ref).toMatchObject({ label: "8790", tip: "Written on pull request 8790" });
  });

  it("says who has to answer", () => {
    expect(card(first)).toMatchObject({
      author: "You",
      tag: { label: "Must fix", tone: "bad" },
      state: { label: "Replied to you", tone: "info" },
      file: { path: "src/Menu/MenuService.cs", line: 41 },
      replies: [{ author: "Noor Bakr" }],
    });
    const waits = card(second);
    expect(waits.state).toMatchObject({ label: "Waits for the author", tone: "muted" });
    expect([waits.reply, waits.askLead]).toEqual([undefined, undefined]);
    // Neither is something the person did or has to do: no mark stands before the words.
    expect(card(ida).state).toMatchObject({ label: "From another reviewer", mark: null });
    expect(waits.state.mark).toBeNull();
  });

  it("is the person's alone: nobody of the team reads the reply first, and nothing is sent to the team", () => {
    const answered = card(first);
    expect(answered.reply).toBeTypeOf("function");
    expect([answered.replyTip, answered.sendToTeam, card(ida).sendToTeam]).toEqual([undefined, undefined, undefined]);
    expect(answered.more!.map((m) => m.id)).not.toContain("line");
  });

  it("is resolved and opened again", () => {
    const open = card(first);
    expect([typeof open.resolve, open.reopen]).toEqual(["function", undefined]);
    expect(open.more!.filter((m) => m.checked).map((m) => m.id)).toEqual(["thread-active"]);
    const closed = card({ ...first, thread: "resolved", state: "closed" });
    expect([closed.state.label, closed.resolve, typeof closed.reopen]).toEqual(["Resolved", undefined, "function"]);
    expect(closed.more!.filter((m) => m.checked).map((m) => m.id)).toEqual(["thread-resolved"]);
  });
});

describe("the sample's threads and its card", () => {
  const tasks = () => ({ 61: sentReview() });
  const after = (all: Record<number, TaskDetail>, action: FactoryAction) => {
    const made = onComment(all, action)!.made;
    all[61] = followed(all[61]!);
    return made;
  };

  it("say the same after a thread is answered and resolved", () => {
    const all = tasks();
    expect(all[61].card.review).toMatchObject({ open: 3, replied: 1 });
    after(all, { type: "commentReply", task: 61, comment: "pr:8790:311:1", text: "Thanks" });
    expect(all[61].card.review).toMatchObject({ open: 3, replied: 1 });
    expect(all[61].comments![1]).toMatchObject({ state: "replyWaits", draft: { text: "Thanks" } });
    after(all, { type: "commentPost", task: 61, comment: "pr:8790:311:1", resolve: true });
    expect(all[61].card.review).toMatchObject({ open: 2, replied: 0 });
    expect(all[61].review!.threads[1]).toMatchObject({ state: "resolved", comments: [{}, {}, { me: true }] });
    expect(all[61].comments![1]).toMatchObject({ state: "closed", draft: null, replies: [{}, { own: true }] });
  });

  it("make a thread of a comment once it is posted", () => {
    const all = tasks();
    const made = after(all, { type: "commentWrite", task: 61, source: "pullRequest", text: "One more thing" })!;
    expect(all[61].review!.threads).toHaveLength(4);
    expect(all[61].comments!.at(-1)).toMatchObject({ id: made, text: "", draft: { text: "One more thing" } });
    after(all, { type: "commentPost", task: 61, comment: made, resolve: false });
    expect(all[61].review!.threads).toHaveLength(5);
    expect(all[61].comments!.at(-1)).toMatchObject({ id: "pr:8790:404:1", text: "One more thing", state: "posted" });
    expect(all[61].card.review).toMatchObject({ open: 4 });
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

it("the sample takes nothing more once it is sent, as the engine", () => {
  const sent = reviewed(draftedReview(), { type: "sendReview", task: 61 })!;
  expect(() => reviewed(sent, { type: "sendReview", task: 61 })).toThrow("This review was sent");
});
