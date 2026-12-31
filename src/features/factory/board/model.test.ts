import { describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { Member, OwnWork, TaskCard } from "@/platform/ipc";
import { boardScenes } from "../sample/scenes/board";
import { workScenes } from "../sample/board";
import { at } from "../sample/people";
import { draftedReview } from "../sample/review";
import { CANCEL, CANCEL_UNTIL, EVENT, reposOrders, splitOrders, TAKE_OFF } from "../sample/repos";
import { card as makeCard, decision, tableForTwo } from "../sample/table";
import { nameOf } from "../shared/names";
import {
  askingCards,
  besideGone,
  buildersBusy,
  columnOf,
  dropIndex,
  filterCount,
  filterFor,
  hasJira,
  holdsNothing,
  isFiltered,
  isNewlyDone,
  landsHere,
  landsIn,
  lanesOf,
  matches,
  isMovable,
  moveFrom,
  needYou,
  NO_FILTER,
  outsideCounts,
  reorder,
  reorderShown,
  repositoryRows,
  shownLanes,
  startCard,
  syncOf,
  typeAhead,
  updatesOf,
  waitsBehind,
  whoHas,
  isEarlier,
} from "./model";

/** Work of the person's own that is no ticket. */
const own = (id: number, over: Partial<OwnWork> = {}) =>
  makeCard(id, {
    title: "Card deposits",
    line: "Your branch, 6 commits",
    own: {
      kind: "branch",
      label: "card-deposits",
      branch: "card-deposits",
      commit: "c1",
      commits: 6,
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
    },
  });

const OPEN = { done: true, earlier: false };
const factory = tableForTwo();
const lanes = shownLanes(lanesOf(factory, NO_FILTER), OPEN);
const orders = workScenes.Main!().factory!;
const ids = (state: string) => lanes.find((l) => l.state === state)!.cards.map((c) => c.id);

describe("columns", () => {
  it("have In review only where a pull request can wait", () => {
    const states = (of: Parameters<typeof lanesOf>[0]) => lanesOf(of, NO_FILTER).map((l) => l.state);
    const four = ["planned", "building", "testing", "done"];
    const five = ["planned", "building", "testing", "review", "done"];
    expect(states(factory)).toEqual(four);
    expect(states({ ...factory, cards: [], columns: [] })).toEqual(four);
    // Its terms, another repository, or a card that is in it.
    expect(states({ ...orders, cards: [], columns: [] })).toEqual(five);
    expect(states({ ...factory, repositories: reposOrders().repositories })).toEqual(five);
    const mine = own(70, { kind: "pullRequest", pullRequest: 8790 });
    expect(states({ ...factory, cards: [{ ...mine, state: "review" }] })).toEqual(five);
    expect(lanesOf(factory, NO_FILTER, true).map((l) => l.state)).toEqual(five);
  });

  it("know which work is merged here, and whether there is a Jira", () => {
    const task = makeCard(47);
    expect(landsHere(task, factory)).toBe(true);
    expect(landsHere(task, orders)).toBe(false);
    expect(landsHere({ ...task, repository: "payments" }, factory)).toBe(false);
    expect([hasJira(factory), hasJira(orders)]).toEqual([false, true]);
    const skipped = orders.sources.map((s) => ({ ...s, state: "skipped" as const }));
    expect(hasJira({ sources: skipped, cards: [] })).toBe(false);
  });

  it("know the branch a task lands on: the one it began on, at home", () => {
    const works = { ...factory, delegation: { ...factory.delegation, branch: "next" } };
    const task = makeCard(47);
    expect(landsIn(task, works)).toBe("next");
    expect(landsIn({ ...task, fromBranch: "main" }, works)).toBe("main");
    const repositories = reposOrders().repositories!;
    const away = repositories.find((r) => !r.home)!;
    expect(landsIn({ ...task, repository: away.id, fromBranch: "old" }, { ...works, repositories })).toBe(
      away.terms.branch,
    );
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
    expect(shown({})).toEqual([8, 0, 0, 0]);
    expect(shown({ earlier: true })).toEqual([8, 0, 0, 37]);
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

describe("work of the person's own", () => {
  it("goes by its branch, its pull request, or its number", () => {
    expect(nameOf(own(70))).toBe("card-deposits");
    expect(nameOf(own(71, { kind: "pullRequest", pullRequest: 8790 }))).toBe("PR 8790");
    expect(nameOf(own(72, { kind: "conversation", label: "Waiting list", branch: null }))).toBe("#72");
  });

  it("is not the team's: no order, nobody on it, nothing asked, below the team's cards", () => {
    const mine = own(70);
    const board = { ...factory, cards: [mine, ...factory.cards] };
    expect(isMovable(mine)).toBe(false);
    expect(whoHas(board, { ...mine, state: "building" })).toBeNull();
    expect(askingCards({ ...board, cards: [{ ...mine, state: "needsYou" }] }).size).toBe(0);
    const planned = lanesOf(board, NO_FILTER).find((l) => l.state === "planned")!;
    expect(planned.cards.at(-1)!.id).toBe(70);
    expect(matches(mine, { ...NO_FILTER, text: "card-dep" })).toBe(true);
  });
});

describe("the Committer", () => {
  it("has the card while it sorts what the Builder left", () => {
    const builder = orders.members.find((m) => m.task === 49)!;
    const committer: Member = { ...builder, name: "Committer", role: "committer", state: "working" };
    const at = orders.cards.find((c) => c.id === 49)!;
    expect(whoHas({ members: [...orders.members, committer] }, at)).toMatchObject({ role: "committer" });
    const done: Member = { ...committer, state: "idle" };
    expect(whoHas({ members: [...orders.members, done] }, at)).toMatchObject({ role: "builder" });
  });

  it("holds nothing up with a question about a file that stays out", () => {
    expect(holdsNothing({ id: "commit-52", blocks: [] })).toBe(true);
    expect(holdsNothing({ id: "commit-52", blocks: [52] })).toBe(false);
    expect(holdsNothing({ id: "d52", blocks: [] })).toBe(false);
  });

  it("leaves the card it asks about in its place, and counts it among those that need the person", () => {
    const testing = (decisions: typeof orders.decisions) =>
      lanesOf({ ...orders, decisions }, NO_FILTER)
        .find((l) => l.state === "testing")!
        .cards.map((c) => c.id);
    const asks = { ...orders.decisions[0]!, task: 44, blocks: [] };
    expect(testing([{ ...asks, id: "commit-44" }])).toEqual([45, 44]);
    expect(testing([{ ...asks, id: "d44" }])).toEqual([44, 45]);
    expect(askingCards({ ...orders, decisions: [{ ...asks, id: "commit-44" }] }).has(44)).toBe(true);
  });
});

describe("typing", () => {
  it("finds a card by its key, and by the number in it", () => {
    const all = lanesOf(orders, NO_FILTER);
    expect(typeAhead(all, 53, "ord-733")).toBe(52);
    expect(typeAhead(all, 53, "733")).toBe(52);
    expect(typeAhead(all, 53, "#733")).toBeNull();
    // A number of the board's own comes first.
    expect(typeAhead(all, 53, "49")).toBe(49);
  });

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

  it("finds a card by the words it shows, in the person's language", async () => {
    const waiting = { ...card(43), line: "Starts as soon as there is room." };
    await setLocale("zh");
    try {
      expect(matches(waiting, { ...NO_FILTER, text: "有空位" })).toBe(true);
      expect(matches(waiting, { ...NO_FILTER, text: "as soon as" })).toBe(true);
    } finally {
      await setLocale("en");
    }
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
    expect(shown({ text: "ord-733" })).toEqual([52]);
    expect(shown({ text: "ord-806" })).toEqual([62]);
    expect(shown({ text: "#52" })).toEqual([52]);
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

it("counts the open tickets and pull requests that are read", () => {
  expect(outsideCounts(orders)).toEqual({ jira: 5, azure: 3 });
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

describe("what waits for the person", () => {
  const plain = (id: number, over: Partial<TaskCard> = {}) => makeCard(id, { state: "building", ...over });
  const asks = (id: string, task: number | null) => decision(id, "Go on?", at("15:00"), { task, blocks: [] });

  it("counts a task once, however many questions it has, and a question about the project", () => {
    const cards = [plain(1), plain(2, { state: "needsYou" }), plain(3)];
    const needs = needYou({ cards, decisions: [asks("a", 1), asks("b", 1), asks("c", null)] });
    expect([needs.count, [...needs.cards]]).toEqual([3, [1, 2]]);
  });
});

describe("the tasks that hold the Builders", () => {
  const base = tableForTwo();
  const limits = { ...base.limits, builders: 2 };
  const building = (id: number, over: Partial<TaskCard> = {}) => makeCard(id, { state: "building", ...over });
  const busy = (cards: TaskCard[], members = base.members.filter((m) => m.role === "lead"), paused = false) =>
    buildersBusy({ cards, members, limits, paused });

  it("are those in Building once every place is taken", () => {
    expect(busy([building(1)])).toEqual([]);
    expect(busy([building(1), building(2), makeCard(3)])).toEqual([1, 2]);
  });

  it("are not the ones that are held, which leave their place", () => {
    const hold = { reason: "decision", text: "Waits for you" } as TaskCard["hold"];
    expect(busy([building(1), building(2, { hold })])).toEqual([]);
  });

  it("are not the person's own work or reviews", () => {
    const { review } = draftedReview().card;
    expect(busy([building(1), building(2, { review }), own(3, {})].map((c) => ({ ...c, state: "building" })))).toEqual(
      [],
    );
  });

  it("are the ones the Builders are on when those stand elsewhere, and none while paused", () => {
    const builder = base.members.find((m) => m.role === "builder")!;
    const members = [7, 8].map((task) => ({ ...builder, name: `Builder-${task}`, state: "working" as const, task }));
    expect(busy([makeCard(7, { state: "testing" })], members)).toEqual([7, 8]);
    expect(busy([building(1), building(2)], members, true)).toEqual([]);
  });
});

describe("several repositories", () => {
  const several = reposOrders();
  const alone = tableForTwo();
  const cardOf = (id: number) => several.cards.find((c) => c.id === id)!;
  const only = (...repositories: string[]) => ({ ...NO_FILTER, repositories });
  const shown = (...repositories: string[]) =>
    several.cards.filter((c) => matches(c, only(...repositories))).map((c) => c.id);

  it("shows the cards of one, and home by its own id", () => {
    expect(shown("payments")).toEqual([58]);
    expect(shown("notify")).toEqual([47]);
    expect(shown("home")).toContain(52);
    expect(shown("home")).not.toContain(58);
    expect(shown()).toHaveLength(several.cards.length);
    expect(filterCount(only("payments"))).toBe(1);
    expect(isFiltered(only("payments"))).toBe(true);
  });

  it("finds a card by the name of its repository", () => {
    expect(matches(cardOf(58), { ...NO_FILTER, text: "payments receipts" })).toBe(true);
    expect(matches(cardOf(52), { ...NO_FILTER, text: "payments" })).toBe(false);
  });

  it("offers those with work, counts what the team has, and keeps the one that is chosen", () => {
    expect(repositoryRows(several, []).map((r) => [r.name, r.count])).toEqual([
      ["orders", 8],
      ["payments", 1],
      ["kitchen-screen", 1],
      ["notify", 1],
    ]);
    expect(repositoryRows(several, ["loyalty"]).map((r) => r.id)).toContain("loyalty");
  });

  it("hides no card for a repository that is gone, nor in a factory with home alone", () => {
    const gone = only("payments", "gone");
    expect(filterFor(several, gone).repositories).toEqual(["payments"]);
    expect(filterFor(several, only("payments")).repositories).toEqual(["payments"]);
    expect(filterFor(alone, only("payments")).repositories).toEqual([]);
    expect(repositoryRows(alone, [])).toEqual([]);
    // The board draws its columns again only for another filter.
    expect(filterFor(alone, NO_FILTER)).toBe(NO_FILTER);
  });

  it("names what a planned card waits for until that is done", () => {
    expect(waitsBehind(cardOf(47), several)).toEqual(["ORD-733"]);
    const landed = several.cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
    expect(waitsBehind(cardOf(47), { ...several, cards: landed })).toEqual([]);
    expect(waitsBehind(makeCard(2, { after: [42] }), alone)).toEqual([]);
  });
});

describe("a task with sub-tasks", () => {
  const split = splitOrders();
  const lane = (state: string, filter = NO_FILTER) =>
    lanesOf(split, filter)
      .find((l) => l.state === state)!
      .cards.map((c) => c.id);
  const only = (...repositories: string[]) => ({ ...NO_FILTER, repositories });
  const cardOf = (id: number) => split.cards.find((c) => c.id === id)!;

  it("has its sub-task right behind it, and Planned in the order work starts in", () => {
    const building = lane("building");
    expect(building.indexOf(EVENT)).toBe(building.indexOf(CANCEL) + 1);
    const planned = lane("planned").filter((id) => [CANCEL_UNTIL, TAKE_OFF].includes(id));
    expect(planned).toEqual([CANCEL_UNTIL, TAKE_OFF]);
  });

  it("stays while one of its sub-tasks is in the repository that is shown", () => {
    expect(lane("building", only("shared-contracts"))).toEqual([CANCEL, EVENT]);
    expect(lane("building", only("kitchen-screen"))).toContain(CANCEL);
    expect(lane("building", only("payments"))).not.toContain(CANCEL);
  });

  it("is found with its sub-tasks by its name", () => {
    expect(lane("planned", { ...NO_FILTER, text: "ORD-820" })).toEqual([CANCEL_UNTIL, TAKE_OFF]);
  });

  it("keeps no Builder busy and is with nobody", () => {
    const { limits } = split;
    expect(buildersBusy({ ...split, limits: { ...limits, builders: 1 }, members: [] })).not.toContain(CANCEL);
    expect(whoHas(split, cardOf(CANCEL))).toBeNull();
    expect(whoHas(split, cardOf(EVENT))?.role).toBe("builder");
  });

  it("says what a sub-task waits for", () => {
    expect(waitsBehind(cardOf(CANCEL_UNTIL), split)).toEqual(["ORD-831"]);
  });
});
