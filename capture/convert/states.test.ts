// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Board, Switch } from "./board.ts";
import { chooseStates, planStates, stateTitle, usualProps, type PlannedState } from "./states.ts";

const THEME: Switch = { editor: "enum", options: ["Islands Light", "Islands Dark"], default: "Islands Light" };
const choice = (options: unknown[], first: unknown = options[0]): Switch => ({
  editor: "enum",
  options,
  default: first,
});
const board = (switches: Record<string, Switch>, more: Partial<Board> = {}): Board => ({
  name: "Main",
  title: "The board",
  css: [],
  template: "",
  logic: "",
  size: null,
  switches,
  ...more,
});
const titles = (states: PlannedState[]) => states.map((state) => state.title);

describe("the states of a board", () => {
  it("starts dark with every switch at its default, then turns one at a time", () => {
    const states = planStates(
      board({ theme: THEME, show: choice(["nothing", "menu", "past"]), two: choice(["a", "b"], "b") }),
    );
    expect(states.map(({ title, props }) => [title, props])).toEqual([
      ["Usual", { theme: "Islands Dark", show: "nothing", two: "b" }],
      ["Menu", { theme: "Islands Dark", show: "menu", two: "b" }],
      ["Past", { theme: "Islands Dark", show: "past", two: "b" }],
      ["A", { theme: "Islands Dark", show: "nothing", two: "a" }],
      ["At the end", { theme: "Islands Dark", show: "nothing", two: "b" }],
    ]);
    expect(states.at(-1)!.atEnd).toBe(true);
  });

  it("turns a yes or no switch, and leaves text, ranges and functions as they are", () => {
    const switches: Record<string, Switch> = {
      menuIcons: { editor: "boolean", default: true },
      say: { editor: "text", default: "af" },
      far: { editor: "range", default: 3 },
      ask: { editor: null },
    };
    expect(titles(planStates(board(switches)))).toEqual(["Usual", "Without menu icons", "At the end"]);
    expect(usualProps(board(switches))).toEqual({ menuIcons: true, say: "af", far: 3 });
  });

  it("gives every state a title of its own", () => {
    const states = planStates(
      board({ sub: choice(["", "chg:Open In", "stg:Open In"]), other: choice(["x", "Open In"]) }),
    );
    expect(titles(states)).toEqual(["Usual", "Open In", "Open In (stg)", "Open In (other)", "At the end"]);
  });

  it.each([
    ["show", "nothing", "Nothing"],
    ["sub", "", "Nothing"],
    ["sub", "tb:More Run/Debug", "More Run/Debug"],
    ["against", "10:36", "10:36"],
    ["paused", "true", "Paused"],
  ])("calls %s = %s “%s”", (name, option, title) => {
    expect(stateTitle(name, option)).toBe(title);
  });

  it("takes the boards that only show this one, once and by their own title", () => {
    const shownBy = board(
      {},
      {
        name: "MainVolume",
        title: "With a lot live",
        template: '<div><dc-import name="Main" theme="{{theme}}" show="volume"></dc-import></div>',
      },
    );
    const main = board({ show: choice(["nothing", "volume"]) });
    const states = planStates(main, { shownBy: [shownBy] });
    expect(titles(states)).toEqual(["Usual", "With a lot live", "At the end"]);
    expect(states[1]!.props).toEqual({ show: "volume" });
    expect(() => planStates(main, { shownBy: [board({}, { name: "Other", template: "<p>Hi</p>" })] })).toThrow(
      "Other does not only show Main",
    );
  });

  it("adds the clicks somebody asked for on this board", () => {
    const clicks = [
      { board: "Main", title: "The menu", click: ["More"] },
      { board: "Other", title: "Not here", click: ["More"] },
    ];
    const states = planStates(board({}), { clicks });
    expect(titles(states)).toEqual(["Usual", "The menu", "At the end"]);
    expect(states[1]!.click).toEqual(["More"]);
  });
});

describe("choosing among the drawings", () => {
  const drawn = (title: string, html: string, more: Partial<PlannedState> = {}) => ({
    html,
    state: { title, props: {}, turned: "", ...more },
  });
  const names = (list: { state: PlannedState }[]) => list.map(({ state }) => state.title);

  it("keeps drawings that are the same once", () => {
    const { kept, left } = chooseStates([
      drawn("Usual", "a"),
      drawn("Menu", "a"),
      drawn("Past", "b"),
      drawn("End", "b"),
    ]);
    expect(names(kept)).toEqual(["Usual", "Past"]);
    expect(left).toEqual([]);
  });

  it("keeps as many as a frame of the book takes, and says which it left", () => {
    const many = Array.from({ length: 27 }, (_, index) =>
      drawn(`S${index}`, `${index}`, { turned: index ? "sub" : "" }),
    );
    const { kept, left } = chooseStates(many);
    expect(kept).toHaveLength(24);
    expect(names(left)).toEqual(["S24", "S25", "S26"]);
  });

  it("keeps the first, what was asked for, and some of each switch, in their order", () => {
    const states = [
      drawn("Usual", "0"),
      ...["1", "2", "3", "4"].map((n) => drawn(`Long ${n}`, `l${n}`, { turned: "long" })),
      drawn("Short 1", "s1", { turned: "short" }),
      drawn("Asked", "x", { asked: true }),
    ];
    const { kept, left } = chooseStates(states, 5);
    expect(names(kept)).toEqual(["Usual", "Long 1", "Long 2", "Short 1", "Asked"]);
    expect(names(left)).toEqual(["Long 3", "Long 4"]);
  });
});
