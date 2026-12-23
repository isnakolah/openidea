import { describe, expect, it } from "vitest";
import type { TaskUse, TurnUse, UsageRecord } from "@/platform/ipc";
import { failedUsageDetail, usageDetail } from "../sample/usage";
import {
  byAgent,
  byStatus,
  byTool,
  contextSession,
  costOf,
  folded,
  idleServers,
  inScope,
  loadedGroups,
  merged,
  share,
  short,
  timeSplit,
  tokensOf,
  topTurn,
  traceOf,
  turnsOf,
  waitsOf,
} from "./usage";
import { nameIn, sessionOf } from "./usageWords";

const use = usageDetail().usage as TaskUse;
const all = turnsOf(use.sessions);

const turn = (over: Partial<TurnUse>): TurnUse => ({
  number: 1,
  startedMs: 0,
  endedMs: 10,
  state: "building",
  again: false,
  tokens: null,
  costUsd: null,
  modelMs: 0,
  toolMs: 0,
  waitMs: 0,
  tools: [],
  calls: [],
  leftOut: 0,
  ...over,
});

describe("tokens", () => {
  it("add up to the same total by agent, by status and by turn", () => {
    const { all: total } = tokensOf(all);
    const sum = (rows: readonly { tokens: { all: number } }[]) => rows.reduce((n, r) => n + r.tokens.all, 0);
    expect(total).toBe(412_000);
    expect(sum(byAgent(use))).toBe(total);
    expect(sum(byStatus(all))).toBe(total);
    expect(all.reduce((n, t) => n + tokensOf([t]).all, 0)).toBe(total);
  });

  it("list the agent that used the most first, with what came from the cache", () => {
    const rows = byAgent(use);
    expect(rows.map((r) => [r.member, short(r.tokens.all), short(r.tokens.cached), r.turns])).toEqual([
      ["Builder-1", "231k", "148k", 9],
      ["Tester-1", "96k", "52k", 6],
      ["Lead", "58k", "31k", 5],
      ["Reviewer", "27k", "9k", 2],
    ]);
    expect(rows[0]!.costUsd).toBeCloseTo(1.52);
  });

  it("keep the work after a return apart", () => {
    const rows = byStatus(all).map((r) => [r.state, r.again, short(r.tokens.all)]);
    expect(rows).toEqual([
      ["planned", false, "22k"],
      ["building", false, "138k"],
      ["testing", false, "71k"],
      ["building", true, "61k"],
      ["testing", true, "54k"],
      ["review", false, "66k"],
    ]);
  });

  it("add up while it is tested the first time too", () => {
    const early = failedUsageDetail().usage as TaskUse;
    expect(byAgent(early).map((r) => short(r.tokens.all))).toEqual(["138k", "58k", "35k", "16k"]);
    expect(byStatus(turnsOf(early.sessions)).map((r) => short(r.tokens.all))).toEqual(["22k", "138k", "71k", "16k"]);
  });

  it("are not known while the only turn of a row runs", () => {
    const [row] = byStatus([turn({ endedMs: null })]);
    expect(row).toMatchObject({ running: true, tokens: { all: 0, known: false } });
    const none = { fresh: 0, cached: 0, output: 0 };
    expect(tokensOf([turn({ tokens: none }), turn({ endedMs: null })])).toMatchObject({ all: 0, known: true });
  });

  it("count only the one agent in its scope", () => {
    expect(tokensOf(turnsOf(inScope(use, "Tester-1"))).all).toBe(96_000);
    expect(inScope(use, "Nobody")).toEqual([]);
  });

  it("leave out what was not reported instead of counting it as nothing", () => {
    expect(costOf([turn({}), turn({ costUsd: 0.5 })])).toBe(0.5);
    expect(costOf([turn({})])).toBeNull();
  });
});

describe("tools and turns", () => {
  it("adds the calls of a tool over the turns and keeps servers apart", () => {
    const read = { name: "Read", server: null, calls: 2, failed: 1, ms: 5, tokens: 10 };
    const rows = byTool([turn({ tools: [read] }), turn({ tools: [read, { ...read, server: "Files", tokens: 50 }] })]);
    expect(rows).toEqual([
      { ...read, server: "Files", tokens: 50 },
      { ...read, calls: 4, failed: 2, ms: 10, tokens: 20 },
    ]);
    expect(byTool(all)[0]).toMatchObject({ name: "Read", calls: 48 });
  });

  it("folds a long tail, but not a single row", () => {
    const rows = byTool(all);
    expect(rows).toHaveLength(7);
    expect(folded(rows, 6)).toEqual({ shown: rows, rest: [] });
    expect(folded(rows, 5).rest).toEqual(rows.slice(5));
  });

  it("names the turn that used the most and what it called", () => {
    expect(topTurn(all)).toMatchObject({ index: 13, tool: "Read", calls: 9 });
    expect(topTurn([turn({})])).toBeNull();
  });

  it("writes amounts short", () => {
    expect([0, 812, 1000, 412_345, 999_600, 1_000_000, 1_440_000].map(short)).toEqual([
      "0",
      "812",
      "1k",
      "412k",
      "1M",
      "1M",
      "1.4M",
    ]);
    expect([share(0, 10), share(1, 1000), share(5, 10), share(5, 0)]).toEqual(["0%", "0.5%", "50.0%", "0%"]);
  });
});

describe("time", () => {
  it("joins what overlaps", () => {
    expect(
      merged([
        [5, 8],
        [0, 3],
        [2, 4],
        [9, 9],
      ]),
    ).toEqual([
      [0, 4],
      [5, 8],
    ]);
  });

  it("splits the open time without a rest, agents side by side counted once", () => {
    const turns = [
      turn({ startedMs: 10, endedMs: 50, modelMs: 30, toolMs: 10, waitMs: 4 }),
      turn({ startedMs: 30, endedMs: 60, modelMs: 30, toolMs: 10 }),
    ];
    // Asked while they worked on, and answered after they had stopped.
    const split = timeSplit({ startedMs: 0, doneMs: null }, turns, [{ askedMs: 40, answeredMs: 80 }], 100);
    expect(split).toEqual({ openMs: 100, workingMs: 46, modelMs: 34.5, toolsMs: 11.5, personMs: 24, lineMs: 30 });
  });

  it("counts a running turn and an open question up to now, and stops when the task is done", () => {
    const running = [turn({ startedMs: 0, endedMs: null })];
    expect(timeSplit({ startedMs: 0, doneMs: null }, running, [], 70).workingMs).toBe(70);
    const asked = [{ askedMs: 20, answeredMs: null }];
    expect(timeSplit({ startedMs: 0, doneMs: null }, [], asked, 50).personMs).toBe(30);
    expect(timeSplit({ startedMs: 0, doneMs: 40 }, [], asked, 50)).toMatchObject({ openMs: 40, personMs: 20 });
  });
});

describe("waits in line", () => {
  const record = (kind: UsageRecord["kind"], atMs: number, task = 1): UsageRecord => ({
    kind,
    atMs,
    task,
    text: "",
    bytes: null,
  });

  it("last until the task starts, or its next turn does", () => {
    const log = [record("wait", 10), record("start", 30), record("wait", 50), record("wait", 5, 2)];
    expect(waitsOf(log, 1, [turn({ startedMs: 65 })], 100)).toEqual({ times: 2, ms: 35 });
    expect(waitsOf(log, 3, [], 100)).toEqual({ times: 0, ms: 0 });
  });

  it("are one wait when only the reason changes, and go on up to now", () => {
    expect(waitsOf([record("wait", 10), record("wait", 20)], 1, [turn({ startedMs: 5 })], 40)).toEqual({
      times: 1,
      ms: 30,
    });
  });
});

describe("who used it", () => {
  it("is called by the role it had alone, the Committer too", () => {
    const rows = [
      { member: "Committer", role: "committer" },
      { member: "Builder-1", role: "builder" },
      { member: "Builder-2", role: "builder" },
    ] as const;
    expect(rows.map((r) => nameIn(rows, r.member))).toEqual(["Committer", "Builder 1", "Builder 2"]);
    expect(sessionOf(rows, "Committer")).toBe("the Committer's session");
  });
});

describe("what was loaded", () => {
  it("finds the servers nobody called, never the IDE's own", () => {
    const groups = loadedGroups(use.sessions);
    expect(groups.map((g) => [g.kind, g.used, g.items.length, g.tokens])).toEqual([
      ["server", 2, 4, 9000],
      ["skill", 2, 3, 2000],
      ["memory", 3, 5, 4000],
      ["plugin", 1, 1, 1000],
    ]);
    expect(idleServers(groups).map((s) => s.name)).toEqual(["Jira", "Browser"]);
    const [first, ...rest] = use.sessions;
    const calledByOne = [
      { ...first!, loaded: first!.loaded.map((l) => (l.name === "Jira" ? { ...l, used: true } : l)) },
      ...rest,
    ];
    expect(idleServers(loadedGroups(calledByOne)).map((s) => s.name)).toEqual(["Browser"]);
  });

  it("no longer counts servers that are off", () => {
    const groups = loadedGroups(use.sessions, ["Browser", "Jira"]);
    expect(groups[0]).toMatchObject({ used: 2, tokens: 3000 });
    expect(idleServers(groups)).toEqual([]);
  });

  it("shows the Builder's context, else the last that tells", () => {
    expect(contextSession(use.sessions)?.member).toBe("Builder-1");
    expect(contextSession(inScope(use, "Lead"))?.member).toBe("Lead");
    expect(contextSession(use.sessions.map((s) => ({ ...s, context: null })))).toBeNull();
  });
});

it("puts every turn on one line, the running one up to now", () => {
  const running = usageDetail(14, true).usage as TaskUse;
  const last = turnsOf(running.sessions).at(-1)!;
  const { turns, fromMs, toMs } = traceOf(running.sessions, last.startedMs + 5000);
  expect(turns.map((t) => t.number)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  expect([fromMs, toMs]).toEqual([turns[0]!.turn.startedMs, last.startedMs + 5000]);
});
