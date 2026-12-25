import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TicketWork, TicketWorkHistory } from "@/platform/ipc";
import * as actions from "@/platform/actions";
import { lateOrders } from "../sample/activity";
import { at } from "../sample/people";
import { jiraAnswers } from "../sample/story";
import { setNow } from "../shared/format";
import type { PageOf } from "./pageOf";
import { threadsOf, workLines } from "./workHistory";

let history: TicketWorkHistory;
beforeEach(async () => {
  setNow(at("15:07"));
  history = await jiraAnswers.ticketWorkHistory!("CRT-806", false);
});
afterEach(() => {
  setNow(null);
  vi.restoreAllMocks();
});

const told = (work: TicketWork[] = [], known: TicketWorkHistory | null = history) =>
  workLines(null, work, known)
    .toSorted((a, b) => b.atMs - a.atMs)
    .map((l) => [l.who, l.text]);

it("tells what was done for a ticket long ago: commits, the pull request, its reviews and its merge", () => {
  expect(told()).toEqual([
    ["Ida Holm", "Pull request 8812 Opened as a draft"],
    ["Ida Holm, You", "**4 commits** on `feature/CRT-806-refund-report`"],
    ["", "Pull request 8655 Merged into `main`"],
    ["Noor Bakr", "Pull request 8655 Approved"],
    ["You", "Pull request 8655 Approved"],
    ["Noor Bakr", "Pull request 8655 Changes asked for"],
    ["Ida Holm", "Pull request 8655 Opened"],
    ["Ida Holm", "Commit **Keep the reason of a refund**"],
  ]);
});

it("tells a pull request of GitHub with who merged it, and closed where it was given up", () => {
  const [first] = history.pullRequests;
  const of = (over: Partial<typeof first>): TicketWorkHistory => ({
    ...history,
    commits: [],
    pullRequests: [{ ...first!, host: "gitHub", votes: [], ...over }],
  });
  expect(told([], of({ mergedBy: "Noor Bakr" }))[0]).toEqual(["Noor Bakr", "Pull request 8655 Merged into `main`"]);
  expect(told([], of({ pr: { ...first!.pr, status: "abandoned" } }))[0]).toEqual(["", "Pull request 8655 Closed"]);
});

it("opens each commit of a day", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const day = workLines(null, [], history).find((l) => l.parts)!;
  expect(day.parts!.map((p) => p.who)).toEqual(["Ida Holm", "Ida Holm", "Ida Holm", "You"]);
  // Each is found by their own name, and where there is little room the branch is left out.
  expect(day.by).toEqual(["Ida Holm", "You"]);
  expect(day.brief).toBe("**4 commits**");
  day.parts![1]!.open!();
  expect(run).toHaveBeenCalledWith("vcs.showCommit", "51ab90f2");
});

it("says what the board knows until the rest is read, and says nothing twice then", () => {
  const work = (kind: TicketWork["kind"], target: string, title: string, over: Partial<TicketWork> = {}) =>
    ({
      kind,
      id: `${kind}:${target}`,
      target,
      title,
      who: "Ida Holm",
      atMs: at("15:20", -1),
      count: 4,
      ...over,
    }) as TicketWork;
  const known = [
    work("conversation", "s1", "Sum refunds", { who: "Claude Code" }),
    work("branch", "feature/a", "feature/a"),
    work("commits", "7d20c4e1", "Sum refunds per shop and day"),
    work("pullRequest", "8655", "Keep the reason", { state: "merged" }),
  ];
  expect(told(known, null)).toEqual([
    ["Claude Code", "Conversation **Sum refunds**"],
    ["Ida Holm", "**4 commits**"],
    ["Ida Holm", "Pull request 8655 Merged"],
  ]);
  const all = told(known).map(([, text]) => text);
  expect(all.filter((t) => t!.includes("8655 Merged"))).toHaveLength(1);
  expect(all.filter((t) => t!.includes("4 commits"))).toHaveLength(1);
});

it("leaves the task's own pull request and commits to the task", () => {
  const detail = lateOrders();
  const own = detail.card.pullRequest!.id;
  const { pr, ...rest } = history.pullRequests[0]!;
  const mine: TicketWorkHistory = {
    ...history,
    commits: [{ ...history.commits[0]!, commit: detail.candidates.at(-1)!.commit }],
    pullRequests: [{ ...rest, pr: { ...pr, id: own } }],
  };
  expect(workLines(detail, [], mine).map((l) => l.text)).toEqual([
    `Pull request ${own} Changes asked for`,
    `Pull request ${own} Approved`,
    `Pull request ${own} Approved`,
  ]);
  const page: PageOf = { kind: "task", detail };
  expect(threadsOf(page, mine)).toEqual([]);
  expect(threadsOf({ kind: "ticket", key: "CRT-806", card: null, dossier: null }, history).map((t) => t.pr)).toEqual([
    8655, 8655, 8812,
  ]);
});
