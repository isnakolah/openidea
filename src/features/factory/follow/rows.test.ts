import { describe, expect, it } from "vitest";
import type { FactorySnapshot, Mirror, TaskCard } from "@/platform/ipc";
import { at, busy, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import { awayRows, evidenceOf, followRows, isFollowable, memberOf, quietOf } from "./rows";
import { running, step } from "./testing";

const atMs = at("15:06");
const mirror = { kind: "following", key: "CRT-719", status: "Open", pullRequests: [] } as unknown as Mirror;
const parted = (over: object) => over as Partial<TaskCard>;

const cards = [
  card(44, { state: "building", people: ["Builder-3"] }),
  card(49, { state: "building", people: ["Builder-1"] }),
  card(50, { state: "needsYou", people: ["Builder-2"] }),
  card(48, { state: "building", hold: { reason: "memory", text: "Waits for memory", sinceMs: at("15:00") } }),
  card(53, { state: "planned", next: true, line: "Starts when a Builder is free" }),
  card(47, { state: "planned" }),
  card(40, { state: "done", people: ["Builder-1"] }),
  card(60, { state: "building", mirror, people: ["Builder-1"] }),
  card(57, { state: "building", people: ["Builder-1"], ...parted({ parts: { total: 2, done: 0, building: 1 } }) }),
];
const members = [
  member("lead", null, { state: "working", activity: "Looks around" }),
  member("builder", 1, busy(49, "Edits WaitingList.cs", "14:48")),
  member("builder", 2, { ...busy(50, "", "14:52"), state: "waiting" }),
  member("builder", 3, { ...busy(44, "", "15:02"), state: "paused" }),
  member("builder", 4, { ...busy(48, "", "14:54"), state: "waiting" }),
];
const factory = (over: Partial<FactorySnapshot> = {}) =>
  tableForTwo({
    cards,
    members,
    setAside: [],
    modelTrouble: [],
    decisions: [decision("d50", "Change the deposit rule?", at("15:04"), { task: 50 })],
    usage: { ...tableForTwo().usage, queue: [] },
    ...over,
  });

describe("everyone", () => {
  const rows = followRows(factory(), [], { atMs });

  it("has who needs you first, then who works with the Lead last, then who waits", () => {
    expect(rows.map((r) => [r.group, r.card?.id ?? "lead", r.number])).toEqual([
      ["needs", 50, 1],
      ["works", 49, 2],
      ["works", 44, 3],
      ["works", "lead", 4],
      ["waits", 53, null],
      ["waits", 48, 5],
    ]);
  });

  it("says what each is at", () => {
    const of = (id: number) => rows.find((r) => r.card?.id === id)!;
    expect(of(50)).toMatchObject({ doing: "Change the deposit rule?", decision: { id: "d50" }, sinceMs: at("15:04") });
    expect(of(44).doing).toBe("Stopped, waits for you to hand it back");
    expect(of(48)).toMatchObject({ doing: "Waits for memory", sinceMs: at("15:00") });
    // Just seated: what the card says of the member.
    expect(of(49)).toMatchObject({ doing: "Edits WaitingList.cs", member: { name: "Builder-1" }, step: null });
  });

  it("has no row for a parent, a ticket of Jira, or what is done", () => {
    expect(rows.map((r) => r.card?.id)).not.toEqual(expect.arrayContaining([57]));
    expect(rows.some((r) => [60, 57, 47, 40].includes(r.card?.id ?? 0))).toBe(false);
  });

  it("puts the parts of a parent on top of their group", () => {
    const own = cards.map((c) => (c.id === 44 ? { ...c, ...parted({ partOf: 57 }) } : c));
    const ids = followRows(factory({ cards: own }), [], { atMs, partsOf: 57 }).map((r) => r.card?.id);
    expect(ids.slice(0, 3)).toEqual([50, 44, 49]);
  });

  it("gives numbers to nine", () => {
    const many = Array.from({ length: 12 }, (_, i) => card(100 + i, { state: "building", people: ["Builder-1"] }));
    const numbers = followRows(factory({ cards: many, decisions: [] }), [], { atMs }).map((r) => r.number);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, null, null, null, null]);
  });
});

describe("a row with a step", () => {
  const row = (now: Parameters<typeof followRows>[1], over: Partial<FactorySnapshot> = {}) =>
    followRows(factory(over), now, { atMs }).find((r) => r.card?.id === 49)!;
  const begun = at("15:05");

  it("says the step and its evidence", () => {
    const edit = step(3, { ...running, task: 49, member: "Builder-1", startedMs: begun, added: 2, removed: 2 });
    expect(row([edit])).toMatchObject({ doing: "Edits OrderService.cs", evidence: "+2 \u22122" });
  });

  it("shows the Committer, who has the task from nobody's list", () => {
    const sorts = step(4, {
      ...running,
      task: 49,
      member: "Committer",
      role: "committer",
      kind: "commits",
      verb: "sort",
      startedMs: begun,
    });
    expect(row([sorts])).toMatchObject({
      member: { name: "Committer", role: "committer" },
      doing: "Sorts the changes",
    });
  });

  it("goes on to the member who has the task now", () => {
    const over = step(4, { task: 49, member: "Builder-1", startedMs: begun, endedMs: begun + 1 });
    const tester = member("tester", 2, busy(49, "Looks around", "15:06"));
    const others = members.map((m) => (m.name === "Builder-1" ? { ...m, task: null, state: "idle" as const } : m));
    expect(row([over], { members: [...others, tester] })).toMatchObject({ member: { name: "Tester-2" }, step: null });
  });

  it("says that it is quiet, but not of a step that runs", () => {
    const ended = step(4, { task: 49, member: "Builder-1", startedMs: at("14:55"), endedMs: at("15:00"), added: 1 });
    expect(row([ended]).evidence).toBe("quiet for 6 min");
    expect(row([{ ...ended, ...running }]).evidence).toBe("+1");
    expect(quietOf(null, at("15:01"), atMs)).toBe("");
  });

  it("says what was done last while the factory is paused", () => {
    const last = step(4, { ...running, task: 49, member: "Builder-1", startedMs: begun });
    expect(row([last], { paused: true })).toMatchObject({ doing: "Edited OrderService.cs", evidence: "" });
  });
});

it("tells what can be followed", () => {
  const now = factory();
  const can = Object.fromEntries(cards.map((c) => [c.id, isFollowable(now, c)]));
  expect(can).toEqual({
    44: true,
    49: true,
    50: true,
    48: true,
    53: false,
    47: false,
    40: false,
    60: false,
    57: false,
  });
});

it("knows a member that has left the team", () => {
  const gone = memberOf(factory(), { member: "Tester-7", role: "tester" });
  expect(gone).toMatchObject({ label: "Tester 7", short: "T7" });
});

it("gives the evidence of each kind of step", () => {
  const tests = { passed: 41, failed: 0, total: 63 };
  expect(evidenceOf(step(1, { added: 4, removed: 1 }))).toBe("+4 \u22121");
  expect(evidenceOf(step(1, { added: 4, removed: 0 }))).toBe("+4");
  expect(evidenceOf(step(1, { kind: "tests", tests }))).toBe("41 of 63");
  expect(evidenceOf(step(1, { kind: "tests", tests: { ...tests, total: null } }))).toBe("41 tests");
  expect(evidenceOf(step(1, { kind: "commits", count: 2, of: { done: 3, all: 6 } }))).toBe("2 commits");
  expect(evidenceOf(step(1, { kind: "review", of: { done: 1, all: 3 }, added: 4 }))).toBe("1 of 3");
  expect(evidenceOf(step(1, { kind: "run" }))).toBe("");
});

describe("while you were away", () => {
  const by = (id: number, name: string, over = {}) => step(id, { member: name, ...over });
  const check = (id: number, failed: number) =>
    by(id, "Tester-2", { kind: "criteria", tests: { passed: 3 - failed, failed, total: 3 } });

  it("tells four of five stretches: what failed, the last one, and the first hand-overs", () => {
    const steps = [
      by(1, "Builder-5"),
      by(2, "Builder-5"),
      by(3, "Committer"),
      check(4, 1),
      by(5, "Builder-5"),
      check(6, 0),
    ];
    expect(awayRows(steps, 1).map((r) => [r.step.id, r.failed])).toEqual([
      [2, false],
      [3, false],
      [4, true],
      [6, false],
    ]);
  });

  it("does not tell of a failure that was mended in the same stretch", () => {
    const tests = (id: number, failed: number) =>
      by(id, "Builder-5", { kind: "tests", tests: { passed: 1, failed, total: 1 + failed } });
    expect(awayRows([tests(1, 1), tests(2, 0), by(3, "Builder-5")], 0).map((r) => r.step.id)).toEqual([3]);
    expect(awayRows([tests(1, 1), by(3, "Builder-5")], 0).map((r) => r.step.id)).toEqual([1]);
  });

  it("has nothing to tell without new steps", () => {
    expect(awayRows([by(1, "Builder-5")], 1)).toEqual([]);
  });
});
