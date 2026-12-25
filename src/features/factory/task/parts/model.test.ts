import { describe, expect, it } from "vitest";
import type { Mirror, TaskCard } from "@/platform/ipc";
import {
  CANCEL,
  CANCEL_UNTIL,
  cancelParent,
  cancelParts,
  EVENT,
  REFUND,
  reposOrders,
  splitOrders,
  TAKE_OFF,
} from "../../sample/repos";
import { card, tableForTwo } from "../../sample/table";
import { familyOf, isParent, isPart, parentOf, partCards, partsOf, placeName, underParents } from "./model";
import type { InParts } from "./types";

const split = splitOrders();
const of = (id: number, factory = split) => factory.cards.find((c) => c.id === id)!;
const ids = (cards: readonly TaskCard[]) => cards.map((c) => c.id);

describe("what belongs to what", () => {
  it("knows a parent and its sub-tasks from the cards", () => {
    expect(partsOf(of(CANCEL))).toEqual({ total: 3, done: 0, building: 1 });
    expect(isPart(of(EVENT))).toBe(true);
    expect(parentOf(of(EVENT), split)?.id).toBe(CANCEL);
    expect(parentOf(of(CANCEL), split)).toBeNull();
    expect(ids(partCards(of(CANCEL), split))).toEqual([EVENT, CANCEL_UNTIL, TAKE_OFF]);
  });

  it("reads a card of an older host as a task of its own", () => {
    const old = card(5);
    expect([isPart(old), isParent(old), parentOf(old, tableForTwo())]).toEqual([false, false, null]);
    expect(isParent({ parts: { total: 0, done: 0, building: 0 } })).toBe(false);
  });

  it("finds a parent and a sub-task that were set aside, those last", () => {
    const [event, until] = cancelParts();
    const aside = { cards: [until!], setAside: [event!, cancelParent()] };
    expect(parentOf(until!, aside)?.id).toBe(CANCEL);
    expect(ids(partCards(cancelParent(), aside))).toEqual([CANCEL_UNTIL, EVENT]);
  });
});

describe("a sub-task of Jira's", () => {
  const mirror = (parent: string | null) =>
    ({ status: "To Do", category: "new", kind: "assigned", parent }) as unknown as Mirror;
  const above = card(70, { ticket: "CRT-900" });
  const below = (parent: string | null) => card(71, { ticket: "CRT-901", mirror: mirror(parent) });

  it("belongs to the ticket above it while the board has that one", () => {
    expect(parentOf(below("crt-900"), { cards: [above] })?.id).toBe(70);
    expect(parentOf(below("CRT-900"), { cards: [] })).toBeNull();
    expect(parentOf(below(null), { cards: [above] })).toBeNull();
  });

  it("is never a sub-task of itself", () => {
    const own = below("CRT-901");
    expect(parentOf(own, { cards: [own] })).toBeNull();
  });
});

it("names the repository of every sub-task, home as well", () => {
  expect([EVENT, CANCEL_UNTIL, TAKE_OFF].map((id) => placeName(of(id), split))).toEqual([
    "shared-contracts",
    "orders",
    "kitchen-screen",
  ]);
});

it("finds a parent by where its sub-tasks are", () => {
  expect(familyOf(of(CANCEL), split)).toEqual({
    repositories: ["shared-contracts", "home", "kitchen-screen"],
    parent: null,
  });
  expect(familyOf(of(EVENT), split)).toEqual({ repositories: ["shared-contracts"], parent: "CRT-820" });
  expect(familyOf(of(REFUND), split).repositories).toEqual(["payments"]);
});

describe("under their parent", () => {
  const [event, until] = cancelParts() as [TaskCard, TaskCard];
  const parent = cancelParent();
  const other = card(5);

  it("puts them right behind it and leaves the others in order", () => {
    const all = [event, other, parent, until];
    expect(ids(underParents(all, { cards: all }, () => true))).toEqual([5, CANCEL, EVENT, CANCEL_UNTIL]);
  });

  it("moves none that is not free, or whose parent is in another column", () => {
    const all = [event, other, parent];
    expect(ids(underParents(all, { cards: all }, () => false))).toEqual(ids(all));
    expect(ids(underParents([event, other], { cards: all }, () => true))).toEqual([EVENT, 5]);
  });

  it("loses no card when two tickets name each other", () => {
    const a = { ...card(1), partOf: 2 } as TaskCard & InParts;
    const b = { ...card(2), partOf: 1 } as TaskCard & InParts;
    expect(ids(underParents([a, b], { cards: [a, b] }, () => true))).toEqual([1, 2]);
  });
});

it("has none of it in a factory that was never divided", () => {
  const { cards } = reposOrders();
  expect(cards.filter((c) => isPart(c) || isParent(c))).toEqual([]);
});
