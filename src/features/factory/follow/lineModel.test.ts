import { describe, expect, it } from "vitest";
import type { FactorySnapshot } from "@/platform/ipc";
import { lead, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import { lineOf, openFileOf } from "./lineModel";
import { running, step } from "./testing";

const MINUTE = 60_000;
const NOW = 100 * MINUTE;
const builder = member("builder", 5, { state: "working", task: 52, sinceMs: 90 * MINUTE });
const late = card(52, { ticket: "CRT-733", state: "building", people: ["Builder-5"], line: "Writing the fix" });
const factory = (over: Partial<FactorySnapshot> = {}): FactorySnapshot =>
  tableForTwo({ cards: [late], setAside: [], members: [lead, builder], decisions: [], modelTrouble: [], ...over });
const task = { type: "task", task: 52 } as const;
const edits = step(3, { ...running, startedMs: 98 * MINUTE, added: 4, removed: 1 });
const line = (of: FactorySnapshot, one = edits as ReturnType<typeof step> | null) => lineOf(of, task, one, [], NOW);

describe("the line of a task", () => {
  it("says who does what, with its numbers and since when", () => {
    expect(line(factory())).toMatchObject({
      who: { name: "Builder-5" },
      name: "CRT-733",
      isTask: true,
      doing: "Edits OrderService.cs",
      evidence: "+4 \u22121",
      sinceMs: 98 * MINUTE,
      is: "live",
    });
  });

  it("says that it is quiet in place of the numbers and the minutes", () => {
    const over = step(3, { startedMs: 90 * MINUTE, endedMs: 91 * MINUTE, added: 4 });
    expect(line(factory(), over)).toMatchObject({ evidence: "quiet for 9 min", sinceMs: null });
  });

  it("says what waits for the person", () => {
    const asks = decision("d", "Refuse orders at closing time too?", 95 * MINUTE, { task: 52 });
    expect(line(factory({ decisions: [asks] }))).toMatchObject({
      doing: "Refuse orders at closing time too?",
      sinceMs: 95 * MINUTE,
      is: "needs",
    });
  });

  it("stands still while the member is held, and once the task is done", () => {
    const held = { ...builder, state: "paused" as const };
    expect(line(factory({ members: [lead, held] }))).toMatchObject({ is: "still", who: { name: "Builder-5" } });
    const done = { ...late, state: "done" as const, people: [] };
    expect(line(factory({ cards: [done], members: [lead] }))).toMatchObject({
      doing: "Done",
      sinceMs: null,
      is: "still",
      who: { name: "Builder-5" },
    });
  });

  it("has its card's words before the first step, and when it is set aside", () => {
    expect(line(factory(), null).doing).toBe("Writing the fix");
    const aside = { ...late, people: [], hold: { reason: "setAside" as const, text: "Not now", sinceMs: 1 } };
    expect(line(factory({ cards: [], setAside: [aside], members: [lead] }), null)).toMatchObject({
      name: "CRT-733",
      doing: "Not now",
      is: "still",
    });
  });
});

it("counts who works and who waits for the person when everyone is followed", () => {
  const second = card(50, { state: "building", people: ["Builder-2"] });
  const asks = decision("d", "Which one?", 1, { task: 50 });
  const of = factory({
    cards: [late, second],
    members: [{ ...lead, state: "idle" }, builder],
    decisions: [asks],
  });
  const everyone = lineOf(of, { type: "everyone" }, null, [], NOW);
  expect(everyone).toMatchObject({ who: null, name: "Everyone", doing: "1 needs you, 1 working", is: "needs" });
});

describe("a file the person has open", () => {
  const change = step(3, { path: "src/Orders/OrderService.cs", place: "/work/orders.worktrees/CRT-733" });
  const mine = ["/work/orders/src/Orders/OrderService.cs"];
  it("is named when the step changes the same file in its worktree", () => {
    expect(openFileOf(change, factory(), "/work/orders", mine)).toBe("OrderService.cs");
  });
  it.each([
    ["another file", change, ["/work/orders/src/Orders/Orders.cs"]],
    ["the worktree's own copy", change, ["/work/orders.worktrees/CRT-733/src/Orders/OrderService.cs"]],
    ["a step that only reads", { ...change, kind: "read" as const }, mine],
    ["a file of another repository", { ...change, repository: "payments" }, mine],
  ])("is not named for %s", (_, one, open) => {
    expect(openFileOf(one, factory(), "/work/orders", open)).toBeNull();
  });
});
