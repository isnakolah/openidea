import { describe, expect, it } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { deposit, deposits, fromIda, lateOrders, noteOnNow, opensAt } from "../sample/activity";
import { at, lead } from "../sample/people";
import { event, say } from "../sample/task-parts";
import type { HistoryKind, HistoryLine } from "./historyLines";
import type { PageOf } from "./pageOf";
import {
  inRuns,
  dayOf,
  foldedOf,
  isUnread,
  isWaiting,
  matches,
  newestOf,
  questionsOf,
  rowsOf,
  tabOf,
  type ActivityView,
  type StreamRow,
  type StreamSources,
} from "./stream";

const line = (
  id: string,
  time: string,
  kind: HistoryKind,
  text: string,
  over: Partial<HistoryLine> = {},
): HistoryLine => ({ id, atMs: at(time), kind, who: "Lead", icon: null, text, ...over });

/** Newest first, as `historyLines` gives them. */
const LINES: readonly HistoryLine[] = [
  line("to-review", "14:52", "status", "Status **Testing** → **In review**"),
  line("opened", "14:52", "pullRequest", "Pull request **8768** opened"),
  line("to-testing", "14:32", "status", "Status **Building** → **Testing**", { who: "Builder" }),
  line("to-building", "14:05", "status", "Status **Planned** → **Building**"),
];

const page = (detail: TaskDetail): PageOf => ({ kind: "task", detail });
const read = (detail: TaskDetail, over: Partial<StreamSources> = {}) =>
  rowsOf(page(detail), { decisions: [], lines: LINES, members: detail.people, ...over });
const ids = (rows: readonly StreamRow[]) => rows.map((r) => r.id);

const EVERYTHING: ActivityView = { tab: "all", who: new Set(), kinds: new Set() };
const only = (over: Partial<ActivityView>): ActivityView => ({ ...EVERYTHING, ...over });

describe("the rows of an activity", () => {
  it("bring together what was said, written, asked and done, oldest first", () => {
    expect(ids(read(lateOrders()))).toEqual([
      "a1",
      "a3",
      "a2",
      "to-building",
      "a5",
      "a4",
      "a6",
      "to-testing",
      "a7",
      "a8",
      "a9",
      "opened",
      "to-review",
      "a10",
      "a11",
      "note:now",
      "pr:8768:12:1",
      "jira:90210",
      "opens-at",
    ]);
  });

  it("have what caused a move before the move, whichever way the list runs", () => {
    const handed = say("h", "Builder-1", "14:32", "Ready.", { kind: "handoff" });
    const rows = ids(read({ ...lateOrders(), messages: [handed] }));
    const chain = ["h", "to-testing", "opened", "to-review"];
    expect(rows.filter((id) => chain.includes(id))).toEqual(chain);
    // Newest first is the same story read backwards: the cause is still the earlier one.
    expect(rows.toReversed().filter((id) => chain.includes(id))).toEqual(chain.toReversed());
  });

  it("tell once what the history and a line of the factory both know", () => {
    const moved = event("m", "14:32", "**Moved to Testing**");
    const back = event("r", "14:36", "**Back to Building** · sent back once", { kind: "round" });
    const detail = lateOrders();
    const rows = read({ ...detail, messages: [...detail.messages, moved, back] });
    expect(ids(rows)).not.toContain("m");
    // Nothing in the history says this one, so it stays.
    expect(rows.find((r) => r.id === "r")).toMatchObject({ type: "history", line: { kind: "status" } });
  });

  it("have one line for a decision, whoever else tells it", () => {
    const decided = (rows: readonly StreamRow[]) =>
      rows.flatMap((r) => (r.type === "history" && r.decided ? [[r.id, r.decided.change?.id]] : []));
    expect(decided(read(lateOrders()))).toEqual([["a3", "linked"]]);
    const told = line("linked", "14:03", "code", "Linked by itself: the plan names **CRT-733**");
    const rows = read(lateOrders(), { lines: [...LINES, told] });
    expect(decided(rows)).toEqual([["a3", "linked"]]);
    expect(ids(rows)).not.toContain("linked");
    // What the person took back stays in its place, and is not told again as words of theirs.
    const detail = lateOrders();
    const back = say("back", "You", "14:40", `Undone: ${detail.changes[0]!.what}`, { kind: "notice" });
    const undone = {
      ...detail,
      messages: [...detail.messages, back],
      changes: detail.changes.map((c) => ({ ...c, undone: true })),
    };
    expect(decided(read(undone))).toEqual([["a3", "linked"]]);
    expect(ids(read(undone))).not.toContain("back");
  });

  it("know the ticket's move by what it moved to, and a try that was sent back", () => {
    const detail = lateOrders();
    const ticket = { key: "CRT-733", from: "To Do", to: "In Progress" };
    const change = { ...detail.changes[0]!, id: "c7", ticket, atMs: at("14:05"), undoable: true };
    const back = event("r", "14:37", "**Back to Building** · sent back once", { kind: "round" });
    const lines = [
      line("back:A", "14:36", "code", "Sent back to the Builder, once"),
      line(`ticket:${at("14:05")}:In Progress`, "14:05", "jira", "Jira **To Do** → **In Progress**"),
    ];
    const rows = read({ ...detail, changes: [change], messages: [back] } as TaskDetail, { lines });
    const history = rows.filter((r) => r.type === "history");
    expect(ids(history)).toEqual(["c7", "back:A"]);
    // Its marks come with the line of the history.
    expect(history[0]).toMatchObject({ decided: { change: { id: "c7" }, step: lines[1] } });
  });

  it("say that the worktree is gone", () => {
    const cleanup = { ...lateOrders(), cleanup: { atMs: at("15:31"), freedBytes: 640_000_000 } } as TaskDetail;
    expect(read(cleanup).at(-1)).toMatchObject({ id: "cleanup", line: { kind: "code" } });
  });

  it("show a question once, and its answer in the question", () => {
    const detail = deposits();
    const asked = say("q", "Lead", "12:44", deposit.question, { kind: "decision", decision: deposit.id });
    const answered = { ...deposit, state: "answered" as const, answer: "decline", answeredMs: at("12:50") };
    const answer = (text: string) => say("y", "You", "12:50", text, { kind: "decision", decision: deposit.id });
    const rows = (text: string) =>
      ids(read({ ...detail, messages: [asked, answer(text)] }, { decisions: [answered], lines: [] }));
    expect(rows("Decline")).toEqual(["deposit"]);
    // Words of the person's own are not lost.
    expect(rows("Decline. The rule stays as it is.")).toEqual(["deposit", "y"]);
  });

  it("leave out what the Lead was asked about a comment: the comment says it", () => {
    const detail = lateOrders([{ ...fromIda, requests: ["ask"] }]);
    const asked = say("ask", "Factory", "15:03", "@Lead Ida Holm wrote…");
    expect(ids(read({ ...detail, messages: [...detail.messages, asked] }))).not.toContain("ask");
  });

  it("have words that are not posted as the newest", () => {
    const rows = read(lateOrders([{ ...fromIda, id: "new:1", atMs: null }]));
    expect(rows.at(-1)?.id).toBe("new:1");
    expect(newestOf(rows)).toBe(at("15:03"));
    expect(dayOf(rows.at(-1)!)).toBe(new Date().setHours(0, 0, 0, 0));
  });

  it("of a ticket without a task are its comments and its history", () => {
    const view = {
      id: "90210",
      source: "jira" as const,
      author: "Ida Holm",
      whenMs: at("15:02"),
      ref: null,
      body: "Can the message tell guests when the shop opens again?",
      replies: [],
      state: { label: "New", tone: "info" as const },
    };
    const created = line("created", "09:14", "jira", "**Ida Holm** created the ticket", { who: "Ida Holm" });
    const rows = rowsOf(
      { kind: "ticket", key: "CRT-733", card: null, dossier: null },
      { decisions: [opensAt], lines: [created], members: [], notes: [view] },
    );
    expect(ids(rows)).toEqual(["created", "90210"]);
    expect(rows.map(tabOf)).toEqual(["history", "comments"]);
    expect(rows.some((r) => isUnread(r, at("09:00")))).toBe(false);
  });
});

it("takes the newer copy of a question", () => {
  const answered = { ...opensAt, state: "answered" as const };
  expect(questionsOf(lateOrders(), [answered])).toEqual([answered]);
});

describe("what is shown", () => {
  const rows = read(lateOrders());
  const shown = (view: Partial<ActivityView>) => ids(rows.filter((r) => matches(r, only(view))));

  it("is in one tab besides All", () => {
    expect(shown({ tab: "comments" })).toEqual(["a1", "pr:8768:12:1", "jira:90210"]);
    expect(shown({ tab: "team" })).toContain(noteOnNow.id);
    expect(shown({ tab: "team" })).toContain("opens-at");
    expect(shown({ tab: "history" })).toEqual(["a3", "to-building", "a5", "to-testing", "opened", "to-review"]);
    const [comments, team, history] = (["comments", "team", "history"] as const).map((tab) => shown({ tab }).length);
    expect(comments! + team! + history!).toBe(shown({}).length);
  });

  it("counts what the Lead passed on as the person's own words", () => {
    const passed = read(deposits(true), { lines: [] }).find((r) => r.id === "b9")!;
    expect([tabOf(passed), passed.who]).toEqual(["comments", "You"]);
  });

  it("is narrowed by who did it and, in History alone, by the kind of event", () => {
    expect(shown({ who: new Set(["Ida Holm"]) })).toEqual(["jira:90210"]);
    expect(shown({ who: new Set(["Ida Holm", "Noor Bakr"]) })).toEqual(["pr:8768:12:1", "jira:90210"]);
    expect(shown({ tab: "history", kinds: new Set(["code"]) })).toEqual(["a3", "a5"]);
    expect(shown({ tab: "history", kinds: new Set(["status"]), who: new Set(["Builder"]) })).toEqual(["to-testing"]);
    expect(shown({ kinds: new Set(["code"]) })).toHaveLength(rows.length);
    expect(shown({ tab: "history", who: new Set(["Ida Holm"]) })).toEqual([]);
  });

  it("names a member as everywhere on the page", () => {
    const by = (id: string, members: StreamSources["members"]) =>
      read(lateOrders(), { members }).find((r) => r.id === id)?.who;
    expect(by("a2", [lead])).toBe("Lead");
    expect(by("a1", [lead])).toBe("You");
  });
});

describe("a long activity", () => {
  /** `n` old lines before the 19 rows there are. */
  const long = (n: number, detail = lateOrders()) =>
    read(detail, {
      lines: [...LINES, ...Array.from({ length: n }, (_, i) => line(`old-${i}`, "09:00", "jira", "Priority changed"))],
    });

  it("folds its beginning, and nothing short", () => {
    expect(foldedOf(long(0))).toBe(0);
    expect(foldedOf(long(3))).toBe(0);
    expect(foldedOf(long(4))).toBe(3);
    expect(foldedOf(long(13))).toBe(12);
  });

  it("never folds what waits for the person", () => {
    const early = { ...opensAt, askedMs: at("08:59") };
    expect(foldedOf(long(13, { ...lateOrders(), decisions: [early] }))).toBe(0);
  });
});

it("knows what waits and what is new", () => {
  const rows = read(lateOrders());
  expect(ids(rows.filter(isWaiting))).toEqual(["jira:90210", "opens-at"]);
  expect(ids(rows.filter((r) => isUnread(r, at("14:59"))))).toEqual(["pr:8768:12:1", "jira:90210", "opens-at"]);
  // What happened is not something to read: only words are marked.
  expect(rows.some((r) => r.type === "history" && isUnread(r, 1))).toBe(false);
  expect(rows.some((r) => isUnread(r, null))).toBe(false);
});

describe("many events in a row", () => {
  const history = (id: string, time: string, days = -3): StreamRow => ({
    type: "history",
    id,
    atMs: at(time, days),
    who: "",
    line: { ...LINES[0]!, id, atMs: at(time, days) },
  });
  const run = (n: number, days?: number) => Array.from({ length: n }, (_, i) => history(`e${i}`, `1${i}:00`, days));
  const said = read(lateOrders())
    .filter((r) => r.type === "message")
    .slice(0, 1);
  const shape = (rows: StreamRow[], since = at("16:00")) =>
    inRuns(rows, since).map((i) => (i.type === "changes" ? i.rows.length : i.row.id));

  it("are counted between what people wrote, a day at a time", () => {
    expect(shape([...run(6), ...said])).toEqual([6, said[0]!.id]);
    expect(shape([...run(5), ...said])).toHaveLength(6);
    expect(shape([...run(4, -4), ...run(4, -3), ...said])).toHaveLength(9);
  });

  it("stay where there is nothing else, and where they are news", () => {
    expect(shape(run(8))).toHaveLength(8);
    expect(shape([...run(6), ...said], at("00:00", -4))).toHaveLength(7);
  });

  it("are counted with the decisions among them", () => {
    const [first, ...rest] = run(6);
    expect(shape([{ ...first!, decided: {} } as StreamRow, ...rest, ...said])).toEqual([6, said[0]!.id]);
  });
});
