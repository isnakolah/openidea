import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FoundTask, OwnWork } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { historyRead } from "../../sample/setup";
import { foundCard, lineOf, markOf, namesOf, numberOf, planCards } from "./foundCard";

const DAY = 24 * 60 * 60_000;
/** A Tuesday. */
const NOW = new Date("2026-12-22T15:00:00").getTime();

beforeEach(() => setNow(NOW));
afterEach(() => setNow(null));

const work = (over: Partial<OwnWork> = {}): OwnWork => ({
  kind: "branch",
  label: "table-deposits",
  branch: "table-deposits",
  commit: null,
  commits: 0,
  uncommitted: 0,
  lastMs: null,
  session: null,
  agent: null,
  pullRequest: null,
  url: null,
  threads: 0,
  author: null,
  asksReview: false,
  ...over,
});

const found = (over: Partial<FoundTask> = {}): FoundTask => ({
  id: "branch:table-deposits",
  title: "Table deposits",
  size: "medium",
  priority: "normal",
  state: "started",
  origin: "Branch table-deposits",
  who: "you",
  sources: [],
  commits: [],
  checks: [],
  partial: false,
  accepted: true,
  whose: "you",
  column: "building",
  ...over,
});

describe("the number of a card", () => {
  it("stays the same, is never one of a task, and is never shared", () => {
    const [a, b] = [numberOf("a"), numberOf("b")];
    expect(numberOf("a")).toBe(a);
    expect(a).toBeLessThan(0);
    expect(b).toBeLessThan(0);
    expect(a).not.toBe(b);
  });
});

describe("the line of a card", () => {
  it("counts a branch's commits and says when the last one was", () => {
    expect(lineOf(found({ work: work({ commits: 6, lastMs: NOW - 9 * DAY }) }))).toBe(
      "Your branch, 6 commits, the last one 9 days ago",
    );
    expect(lineOf(found({ work: work({ commits: 1, lastMs: NOW - DAY }) }))).toBe(
      "Your branch, 1 commit, the last one yesterday",
    );
    expect(lineOf(found({ work: work({ commits: 2, lastMs: NOW }) }))).toBe(
      "Your branch, 2 commits, the last one today",
    );
  });

  it("leaves out what is not known", () => {
    expect(lineOf(found({ work: work() }))).toBe("Your branch");
    expect(lineOf(found({ work: work({ commits: 3 }) }))).toBe("Your branch, 3 commits");
    expect(lineOf(found({ work: work({ uncommitted: 1 }) }))).toBe("Your branch, 1 file not committed");
    expect(lineOf(found({ work: null }))).toBe("Branch table-deposits");
  });

  it("names the agent of a conversation, its day and what is not committed", () => {
    const talk = (over: Partial<OwnWork>) => lineOf(found({ work: work({ kind: "conversation", ...over }) }));
    expect(talk({ agent: "Claude Code", lastMs: NOW - 4 * DAY, uncommitted: 3 })).toBe(
      "You and Claude on Friday, 3 files not committed",
    );
    expect(talk({ agent: "codex", lastMs: NOW - 13 * DAY })).toBe("You and Codex on 9 Dec");
    expect(talk({ agent: "claude", lastMs: NOW - DAY })).toBe("You and Claude yesterday");
    expect(talk({ agent: null })).toBe("You and an agent");
  });

  it("says what a pull request waits for", () => {
    const pull = (over: Partial<OwnWork>) => work({ kind: "pullRequest", pullRequest: 8768, ...over });
    expect(lineOf(found({ work: pull({ threads: 2 }) }))).toBe("Your pull request, 2 comments to answer");
    expect(lineOf(found({ work: pull({ threads: 1 }) }))).toBe("Your pull request, 1 comment to answer");
    expect(lineOf(found({ work: pull({}) }))).toBe("Your pull request");
    expect(lineOf(found({ whose: "other", work: pull({ author: "Noor Bakr", asksReview: true }) }))).toBe(
      "Noor Bakr asks for your review",
    );
    expect(lineOf(found({ whose: "other", work: pull({ author: "Noor Bakr" }) }))).toBe("Pull request of Noor Bakr");
  });

  it("is the Lead's reason on a card of the team, and Jira's status on a ticket", () => {
    expect(lineOf(found({ whose: "team", reason: "Guests ask for it most", work: work({ commits: 6 }) }))).toBe(
      "Guests ask for it most",
    );
    expect(lineOf(found({ key: "CRT-820", status: "To Do" }))).toBe("To Do, nobody has it");
    expect(lineOf(found({ key: "CRT-820", status: "In Progress", assignee: "Ida Holm" }))).toBe(
      "In Progress, Ida Holm",
    );
    expect(lineOf(found({ whose: "team", state: "delivered", reason: "x" }))).toBe("Finished before the factory");
  });
});

describe("the kind of a card", () => {
  it("is a plain one, Planned and with its drafted checks, for the team", () => {
    const card = foundCard(
      found({ whose: "team", column: "planned", key: "CRT-733", drafted: ["a", "b", "c"], work: work() }),
    );
    expect(card).toMatchObject({ state: "planned", ticket: "CRT-733", checksTotal: 3, checksPassed: 0 });
    expect([card.own, card.mirror, card.review]).toEqual([null, null, null]);
  });

  it("is the person's own work in the column where it stands", () => {
    const card = foundCard(
      found({ work: work({ kind: "pullRequest", pullRequest: 8768, threads: 2 }), column: "review" }),
    );
    expect(card).toMatchObject({ state: "review", checksTotal: 0, own: { label: "table-deposits" } });
    // The line says it; a mark would open a task that is not there.
    expect(card.own?.threads).toBe(0);
  });

  it("is Jira's when somebody has the ticket", () => {
    const mine = foundCard(found({ key: "CRT-801", status: "In Progress", assignee: "Ida Holm" }));
    expect(mine).toMatchObject({ own: null, ticket: null });
    expect(mine.mirror).toMatchObject({ kind: "assigned", key: "CRT-801", category: "indeterminate" });
    const theirs = foundCard(found({ whose: "other", key: "CRT-802", assignee: "Sam Okoro", column: "planned" }));
    expect(theirs.mirror).toMatchObject({ kind: "following", category: "new", assignee: "Sam Okoro" });
  });

  it("can be handed over when nobody has the ticket", () => {
    const card = foundCard(found({ key: "CRT-820", status: "To Do" }));
    expect(card).toMatchObject({ ticket: "CRT-820", mirror: null, own: { label: "CRT-820", commits: 0 } });
  });

  it("is a review only when the person is asked for one", () => {
    const pull = work({ kind: "pullRequest", pullRequest: 8790, author: "Noor Bakr" });
    const asked = foundCard(found({ whose: "other", column: "review", work: { ...pull, asksReview: true } }));
    expect(asked.review).toMatchObject({ pullRequest: 8790, author: "Noor Bakr", state: "open" });
    expect(foundCard(found({ whose: "other", column: "review", work: pull })).review).toBeNull();
  });

  it("is finished whatever it was, without a time that is not known", () => {
    const card = foundCard(found({ state: "verified", key: "CRT-700", assignee: "Ida Holm" }));
    expect(card).toMatchObject({ state: "done", sinceMs: 0, own: null, mirror: null, ticket: "CRT-700" });
  });
});

describe("what a card says beside its task", () => {
  const team = (over: Partial<FoundTask> = {}) => found({ whose: "team", ...over });

  it("says the place in the plan up to the seventh", () => {
    expect([0, 1, 2, 6].map((i) => markOf(team(), i).tag)).toEqual(["First", "Second", "Third", "Seventh"]);
    expect(markOf(team(), 7).tag).toBeUndefined();
  });

  it("calls a card by its ticket, its number, or New", () => {
    expect(markOf(team({ key: "CRT-733", number: 12 }), 0).name).toBeUndefined();
    expect(markOf(team({ number: 12 }), 0).name).toBe("#12");
    expect(markOf(team(), 0).name).toBe("New");
    expect(markOf(found({ work: work({ kind: "conversation", branch: null }) }), 0).name).toBe("Conversation");
  });

  it("says that nobody has run the checks yet", () => {
    expect(markOf(team({ drafted: ["a", "b", "c"] }), 0).checks).toBe("3 checks are drafted");
    expect(markOf(team({ drafted: ["a"] }), 0).checks).toBe("1 check is drafted");
    expect(markOf(team(), 0).checks).toBeUndefined();
  });

  it("offers nobody else's work to the team", () => {
    expect(markOf(found({ whose: "other", work: work({ author: "Sam Okoro" }) }), 0)).toMatchObject({ kept: true });
    expect(markOf(found({ work: work() }), 0)).toEqual({ branch: "A branch of yours" });
  });

  it("is named in a sentence by its ticket or its number", () => {
    expect(namesOf(found({ key: "CRT-733", number: 12 }))).toEqual(["CRT-733", "#12"]);
    expect(namesOf(found())).toEqual([]);
  });
});

it("puts the team's cards first, in the Lead's order, and leaves out what was taken off", () => {
  const setup = historyRead({
    found: [
      found({ id: "mine" }),
      found({ id: "second", whose: "team", order: 4 }),
      found({ id: "off", whose: "team", order: 1, accepted: false }),
      // The repair of failing tests is before everything else.
      found({ id: "repair:tests", whose: "team", order: 0 }),
    ],
  });
  const cards = planCards(setup);
  expect(cards.map((c) => c.found.id)).toEqual(["repair:tests", "second", "mine"]);
  expect(cards.map((c) => c.mark.tag)).toEqual(["First", "Second", undefined]);
});
