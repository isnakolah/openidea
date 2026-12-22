import { beforeEach, describe, expect, it } from "vitest";
import type { Decision, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { at } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { laterIn, putOff, showWait, useWaits, waitsOf } from "./waits";

const NO_DETAILS: ReadonlyMap<number, TaskDetail> = new Map();
const asks = (id: string, task: number | null, time: string, over: Partial<Decision> = {}) =>
  decision(id, `Question ${id}`, at(time), { task, blocks: task === null ? [] : [task], ...over });

const factory = (decisions: Decision[], over: Partial<FactorySnapshot> = {}): FactorySnapshot => ({
  ...tableForTwo(),
  cards: [
    card(50, { state: "building", title: "Deposits" }),
    card(52, { state: "review", title: "Refuse orders" }),
    card(53, { state: "building", title: "Staff view" }),
  ],
  decisions,
  ...over,
});
const keys = (f: FactorySnapshot, later: readonly string[] = []) =>
  waitsOf(f, NO_DETAILS, new Set(later)).map((w) => w.key);

beforeEach(() => {
  setNow(at("15:07"));
  localStorage.clear();
  useWaits.setState({ open: null, later: [] });
});

describe("what waits for the person", () => {
  it("has what blocks first, each kind oldest first", () => {
    const f = factory([
      asks("free", 53, "14:00", { blocks: [] }),
      asks("second", 50, "15:04"),
      asks("whole", null, "14:30"),
      asks("first", 52, "15:03"),
    ]);
    expect(keys(f)).toEqual(["first", "second", "free", "whole"]);
    expect(waitsOf(f, NO_DETAILS, new Set()).map((w) => w.blocking)).toEqual([true, true, false, false]);
  });

  it("names the task, or the project when it is about none", () => {
    const [first, whole] = waitsOf(factory([asks("a", 52, "15:03"), asks("b", null, "15:04")]), NO_DETAILS, new Set());
    expect(first).toMatchObject({ task: 52, title: "Refuse orders" });
    expect(whole).toMatchObject({ task: null, title: "Table for Two" });
  });

  it("leaves out what was put off, unless it blocks", () => {
    const f = factory([asks("free", 53, "14:00", { blocks: [] }), asks("stuck", 52, "15:03")]);
    expect(keys(f, ["free", "stuck"])).toEqual(["stuck"]);
  });

  it("has a result that waits to be looked at, once", () => {
    const cards = [card(47, { state: "needsYou", title: "Email", line: "Ready for you." })];
    expect(waitsOf(factory([], { cards }), NO_DETAILS, new Set())).toMatchObject([
      { task: 47, question: "Ready for you.", blocking: true, decision: null, need: null },
    ]);
    expect(keys(factory([asks("q", 47, "15:00")], { cards }))).toEqual(["q"]);
  });

  it("goes by the board when a task's own copy still has the question", () => {
    const f = factory([]);
    const old = detailOf(f.cards[0]!, { decisions: [asks("a", 50, "15:03")] });
    expect(waitsOf(f, new Map([[50, old]]), new Set())).toEqual([]);
  });

  it("is nothing where nothing can be answered", () => {
    const f = factory([asks("a", 52, "15:03")]);
    expect(keys({ ...f, external: "inspect" })).toEqual([]);
    expect(keys({ ...f, host: { ...f.host, connected: false } })).toEqual([]);
  });
});

describe("Later", () => {
  it("is remembered per project, until the question is asked for", () => {
    putOff("p", "a");
    putOff("q", "b");
    expect([...laterIn(useWaits.getState().later, "p")]).toEqual(["a"]);
    expect(JSON.parse(localStorage.getItem("openidea.factory.later")!)).toEqual(["p:a", "q:b"]);
    showWait("p", "a");
    expect(useWaits.getState()).toMatchObject({ open: "a", later: ["q:b"] });
  });
});
