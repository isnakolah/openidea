import { describe, expect, it } from "vitest";
import { boardScenes } from "../sample/scenes/board";
import { workScenes } from "../sample/board";
import { card as makeCard, tableForTwo } from "../sample/table";
import {
  askingCards,
  besideGone,
  columnOf,
  dropIndex,
  filterCount,
  isFiltered,
  isNewlyDone,
  lanesOf,
  matches,
  moveFrom,
  NO_FILTER,
  reorder,
  reorderShown,
  shownLanes,
  startCard,
  syncOf,
  typeAhead,
  updatesOf,
  whoHas,
  isEarlier,
} from "./model";

const OPEN = { done: true, earlier: false };
const factory = tableForTwo();
const lanes = shownLanes(lanesOf(factory, NO_FILTER), OPEN);
const orders = workScenes.Main!().factory!;
const ids = (state: string) => lanes.find((l) => l.state === state)!.cards.map((c) => c.id);

describe("columns", () => {
  it("are the same five for every factory", () => {
    const states = lanesOf(factory, NO_FILTER).map((l) => l.state);
    expect(states).toEqual(["planned", "building", "testing", "review", "done"]);
    expect(lanesOf({ ...factory, cards: [], columns: [] }, NO_FILTER).map((l) => l.state)).toEqual(states);
  });

  it("keep a card that needs the person where its work has come to", () => {
    const at = (over: Parameters<typeof makeCard>[1]) => columnOf(makeCard(1, { state: "needsYou", ...over }));
    expect(at({ waitsIn: "testing" })).toBe("testing");
    // Read from a factory that does not say it yet.
    expect(at({ waitsIn: undefined })).toBe("building");
    expect(columnOf(orders.cards.find((c) => c.id === 52)!)).toBe("review");
  });

  it("put what needs the person first, then the team's order, then the tickets and reviews it only shows", () => {
    expect(ids("planned")).toEqual([47, 52, 53]);
    expect(ids("building")).toEqual([50, 44, 43, 46]);
    const of = (state: string) =>
      lanesOf(orders, NO_FILTER)
        .find((l) => l.state === state)!
        .cards.map((c) => c.id);
    expect(of("planned")).toEqual([53, 47, 60]);
    expect(of("building")).toEqual([50, 49, 62]);
    expect(of("review")).toEqual([52, 43, 48, 61]);
  });

  it("put the newest version first in Done, which shows no card while it is closed", () => {
    expect(ids("done")).toEqual([41, 40, 38, 37, 36, 35]);
    expect(shownLanes(lanesOf(factory, NO_FILTER), { ...OPEN, done: false }).at(-1)!.cards).toEqual([]);
  });

  it("fold what was delivered before the factory", () => {
    const first = lanesOf(boardScenes.FirstBoard!().factory!, NO_FILTER);
    const shown = (open: Partial<typeof OPEN>) => shownLanes(first, { ...OPEN, ...open }).map((l) => l.cards.length);
    expect(shown({})).toEqual([8, 0, 0, 0, 0]);
    expect(shown({ earlier: true })).toEqual([8, 0, 0, 0, 37]);
  });

  it("say how many cards there are, not how many a filter shows", () => {
    const small = lanesOf(factory, { ...NO_FILTER, sizes: ["small"] });
    const building = small.find((l) => l.state === "building")!;
    expect(building.cards.map((c) => c.id)).toEqual([46]);
    expect(building.total).toBe(4);
  });

  it("start on the question that waits", () => {
    expect(startCard(lanes, null)).toBe(50);
    expect(startCard(lanes, 43)).toBe(43);
    expect(startCard(lanes, 999)).toBe(50);
  });
});

describe("arrows", () => {
  it("stay in the column up and down and stop at its ends", () => {
    expect(moveFrom(lanes, 47, "down")).toBe(52);
    expect(moveFrom(lanes, 47, "up")).toBe(47);
    expect(moveFrom(lanes, 47, "last")).toBe(53);
    expect(moveFrom(lanes, 53, "down")).toBe(53);
    expect(moveFrom(lanes, 53, "first")).toBe(47);
  });

  it("keep the height sideways as far as the next column reaches", () => {
    expect(moveFrom(lanes, 53, "right")).toBe(43);
    expect(moveFrom(lanes, 46, "right")).toBe(45);
    expect(moveFrom(lanes, 38, "right")).toBe(38);
  });

  it("pass over empty columns", () => {
    const without = lanesOf({ ...factory, cards: factory.cards.filter((c) => c.state !== "testing") }, NO_FILTER);
    expect(moveFrom(without, 44, "right")).toBe(40);
    expect(moveFrom(without, 40, "left")).toBe(44);
  });
});

describe("a card that leaves the board", () => {
  const without = (id: number) =>
    shownLanes(lanesOf({ ...factory, cards: factory.cards.filter((c) => c.id !== id) }, NO_FILTER), OPEN);

  it("hands the keyboard to the next of its column, at the end to the one before", () => {
    expect(besideGone(lanes, without(47), 47)).toBe(52);
    expect(besideGone(lanes, without(53), 53)).toBe(52);
  });

  it("hands it to where the board starts when its column is empty now", () => {
    const only = { ...factory, cards: factory.cards.filter((c) => c.state !== "planned" || c.id === 47) };
    const before = shownLanes(lanesOf(only, NO_FILTER), OPEN);
    const after = shownLanes(lanesOf({ ...only, cards: only.cards.filter((c) => c.id !== 47) }, NO_FILTER), OPEN);
    expect(besideGone(before, after, 47)).toBe(50);
  });
});

describe("typing", () => {
  it("finds a card by number and by the start of a word", () => {
    expect(typeAhead(lanes, 47, "44")).toBe(44);
    expect(typeAhead(lanes, 47, "#5")).toBe(52);
    expect(typeAhead(lanes, 47, "pho")).toBe(46);
    expect(typeAhead(lanes, 47, "drag")).toBe(43);
    expect(typeAhead(lanes, 47, "zzz")).toBeNull();
  });

  it("goes on to the next with the same letter", () => {
    const first = typeAhead(lanes, null, "m")!;
    const second = typeAhead(lanes, first, "mm")!;
    expect(second).not.toBe(first);
    expect(typeAhead(lanes, second, "mm")).not.toBe(second);
  });
});

describe("filter", () => {
  const card = (id: number) => factory.cards.find((c) => c.id === id)!;
  it("reads every word in any order, people included", () => {
    expect(matches(card(43), { ...NO_FILTER, text: "drag builder 3" })).toBe(true);
    expect(matches(card(43), { ...NO_FILTER, text: "drag builder 1" })).toBe(false);
  });

  it("finds what wants a look", () => {
    const f = { ...NO_FILTER, attention: true };
    expect(
      factory.cards
        .filter((c) => matches(c, f))
        .map((c) => c.id)
        .sort(),
    ).toEqual([42, 50]);
  });

  const shown = (over: Partial<typeof NO_FILTER>) =>
    lanesOf(orders, { ...NO_FILTER, ...over })
      .flatMap((l) => l.cards.map((c) => c.id))
      .sort((a, b) => a - b);

  it("shows only what waits for the person, a question on a card that goes on included", () => {
    expect(shown({ needsYou: true })).toEqual([43, 50, 52]);
    const { factory: landing } = boardScenes.PullRequests!();
    // One is asked about while its card still stands in Planned.
    const planned = { ...landing!.decisions[0]!, id: "d47", kind: "plan" as const, task: 47 };
    const asked = { ...landing!, decisions: [...landing!.decisions, planned] };
    expect([...askingCards(asked)].sort()).toEqual([43, 47]);
  });

  it("shows only what changed outside", () => {
    expect(shown({ updates: true })).toEqual([46, 52, 60, 62]);
    expect(isFiltered({ ...NO_FILTER, updates: true })).toBe(true);
  });

  it("shows only what is worked on, what is in Jira, or the person's own tickets", () => {
    expect(shown({ only: "working" })).toEqual([44, 45, 49]);
    expect(shown({ only: "jira" })).toEqual([45, 47, 52, 60, 62]);
    expect(shown({ only: "mine" })).toEqual([60]);
  });

  it("shows only the tasks another view asked for", () => {
    expect(shown({ tasks: [43, 45, 49] })).toEqual([43, 45, 49]);
    expect(filterCount({ ...NO_FILTER, tasks: [43, 45, 49] })).toBe(1);
  });

  it("finds a card by the key of its ticket", () => {
    expect(shown({ text: "crt-733" })).toEqual([52]);
    expect(shown({ text: "crt-806" })).toEqual([62]);
    // And by what else the card says: its pull request, and who changed what.
    expect(shown({ text: "pr 8768" })).toEqual([52]);
    expect(shown({ text: "8790" })).toEqual([61]);
    expect(shown({ text: "noor support" })).toEqual([60]);
  });
});

describe("what changed outside", () => {
  it("is counted on the board, and in Done by a dot", () => {
    expect(updatesOf(orders)).toBe(3);
    expect(orders.cards.filter(isNewlyDone).map((c) => c.id)).toEqual([46]);
  });

  it("says how fresh it is, and when Jira is read for the first time", () => {
    expect(syncOf(orders)).toMatchObject({
      first: false,
      reading: false,
      problem: null,
      lastMs: orders.outside!.lastMs,
    });
    expect(syncOf(workScenes.Loading!().factory!)).toMatchObject({
      first: true,
      reading: true,
      lastMs: null,
      progress: { read: 14, total: 31 },
    });
    // The tickets of the last time are on the board already.
    const again = { ...orders, outside: { reading: true, lastMs: null, problem: null } };
    expect(syncOf(again)).toMatchObject({ first: false, reading: true });
    expect(syncOf(factory)).toBeNull();
  });
});

describe("who has a card", () => {
  const who = (id: number) =>
    whoHas(
      orders,
      orders.cards.find((c) => c.id === id)!,
    );
  it("is the one who works on it, or whose turn is next once the person has answered", () => {
    expect(who(49)).toMatchObject({ role: "builder", member: { name: "Builder-1" } });
    expect(who(45)).toMatchObject({ role: "tester", member: { name: "Tester-1" } });
    expect(who(52)).toEqual({ role: "reviewer", member: null });
  });

  it("is nobody before the work, after it, and for a ticket of Jira", () => {
    expect([who(53), who(46), who(62)]).toEqual([null, null, null]);
  });
});

describe("order of Planned", () => {
  it("puts a card before or after another", () => {
    expect(reorder([1, 2, 3], 1, 3)).toEqual([2, 3, 1]);
    expect(reorder([1, 2, 3], 3, 0)).toEqual([3, 1, 2]);
    expect(reorder([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
  });

  it("leaves cards a filter hides where they are", () => {
    expect(reorderShown([1, 2, 3, 4], [1, 4], 4, 0)).toEqual([4, 1, 2, 3]);
    expect(reorderShown([1, 2, 3, 4], [1, 4], 1, 2)).toEqual([2, 3, 4, 1]);
  });

  it("drops above or below the middle of a card", () => {
    const rects = [
      { top: 0, height: 100 },
      { top: 100, height: 100 },
    ];
    expect(dropIndex(rects, 20)).toBe(0);
    expect(dropIndex(rects, 80)).toBe(1);
    expect(dropIndex(rects, 190)).toBe(2);
  });
});

it("every sample screen can be built", () => {
  for (const make of [...Object.values(boardScenes), ...Object.values(workScenes)]) {
    const { factory: shown, off } = make();
    expect(shown ?? off).toBeTruthy();
  }
});

it("does not take a task done on the person's word for one delivered before the factory", () => {
  const card = { state: "done" as const, version: null };
  expect(isEarlier(card)).toBe(true);
  const closed = { ...card, closed: { atMs: 1, asked: null, change: null } };
  expect(isEarlier(closed)).toBe(false);
});
