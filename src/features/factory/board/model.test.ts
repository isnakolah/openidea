import { describe, expect, it } from "vitest";
import { boardScenes } from "../sample/scenes/board";
import { tableForTwo } from "../sample/table";
import {
  doneShown,
  dropIndex,
  isFirstBoard,
  lanesOf,
  matches,
  moveFrom,
  NO_FILTER,
  reorder,
  reorderShown,
  shownLanes,
  startCard,
  typeAhead,
} from "./model";

const FOLDED = { versions: false, earlier: false, planned: true };
const factory = tableForTwo();
const lanes = shownLanes(lanesOf(factory, NO_FILTER), FOLDED);
const ids = (state: string) => lanes.find((l) => l.state === state)!.cards.map((c) => c.id);

describe("columns", () => {
  it("show In review only where work lands by pull request, or a card still waits in one", () => {
    const states = (l: ReturnType<typeof lanesOf>) => l.map((x) => x.state);
    expect(states(lanesOf(factory, NO_FILTER))).not.toContain("review");
    expect(states(lanesOf(factory, NO_FILTER, true))).toEqual([
      "planned",
      "building",
      "testing",
      "review",
      "needsYou",
      "done",
    ]);
    const waiting = {
      ...factory,
      cards: [...factory.cards, { ...factory.cards[0]!, id: 99, state: "review" as const }],
    };
    expect(
      lanesOf(waiting, NO_FILTER)
        .find((l) => l.state === "review")!
        .cards.map((c) => c.id),
    ).toEqual([99]);
  });

  it("keep the Lead's order, and put the newest version first", () => {
    expect(ids("planned")).toEqual([47, 52, 53]);
    expect(ids("building")).toEqual([44, 43, 46]);
    expect(ids("done")).toEqual([41, 40, 38]);
  });

  it("fold what was delivered before the factory, and the rest of a first plan", () => {
    const { factory: first } = boardScenes.FirstBoard!();
    expect(isFirstBoard(first!)).toBe(true);
    const all = lanesOf(first!, NO_FILTER);
    const shown = (open: Partial<typeof FOLDED>) =>
      shownLanes(all, { ...FOLDED, planned: false, ...open }).map((l) => l.cards.length);
    expect(shown({})).toEqual([5, 0, 0, 0, 0]);
    expect(shown({ planned: true, earlier: true })).toEqual([8, 0, 0, 0, 37]);
  });

  it("show the newest of a few versions, and three of many", () => {
    const { factory: coin } = boardScenes.CoinBoard!();
    const done = (open: Partial<typeof FOLDED>) =>
      shownLanes(lanesOf(coin!, NO_FILTER), { ...FOLDED, ...open }).at(-1)!;
    expect(done({}).cards).toHaveLength(1);
    expect(done({ versions: true }).cards).toHaveLength(2);
    expect([doneShown(3), doneShown(4)]).toEqual([1, 3]);
  });

  it("say how many cards there are, not how many a filter shows", () => {
    const small = lanesOf(factory, { ...NO_FILTER, sizes: ["small"] });
    const building = small.find((l) => l.state === "building")!;
    expect(building.cards.map((c) => c.id)).toEqual([46]);
    expect(building.total).toBe(3);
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
    expect(moveFrom(lanes, 53, "right")).toBe(46);
    expect(moveFrom(lanes, 46, "right")).toBe(45);
    expect(moveFrom(lanes, 38, "right")).toBe(38);
  });

  it("pass over empty columns", () => {
    const without = lanesOf({ ...factory, cards: factory.cards.filter((c) => c.state !== "testing") }, NO_FILTER);
    expect(moveFrom(without, 44, "right")).toBe(50);
    expect(moveFrom(without, 50, "left")).toBe(44);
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
  for (const make of Object.values(boardScenes)) {
    const { factory: shown, off } = make();
    expect(shown ?? off).toBeTruthy();
  }
});
