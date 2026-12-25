import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fold } from "./useFold";

const WIDTHS: Record<string, number> = {
  chip: 90,
  key: 60,
  name: 120,
  one: 80,
  two: 80,
  three: 80,
  tree: 150,
  more: 30,
};
const SIGN = 20;
let row: HTMLElement;
let wide = 0;

/** What of it takes room. */
const widthOf = (id: string) => {
  const el = document.getElementById(id)!;
  if (id === "chip") return el.hasAttribute("data-folded") ? SIGN : WIDTHS.chip!;
  if (id === "name") return row.hasAttribute("data-folded") ? 0 : WIDTHS.name!;
  return el.hasAttribute("data-folded") ? 0 : WIDTHS[id]!;
};
const folded = () => Object.keys(WIDTHS).filter((id) => document.getElementById(id)!.hasAttribute("data-folded"));
const at = (width: number) => {
  wide = width;
  fold(row);
  return folded();
};

beforeEach(() => {
  document.body.innerHTML = `<header>
    <span id="chip" data-chip></span><button id="key"></button><h1 id="name"></h1>
    <nav><button id="one" data-folds="7"></button><button id="two" data-folds="6"></button><button id="three" data-folds="5"></button></nav>
    <button id="tree" data-folds="1"></button><button id="more"></button>
  </header>`;
  row = document.querySelector("header")!;
  vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, wide, 40));
  const end = () => Object.keys(WIDTHS).reduce((sum, id) => sum + widthOf(id), 0);
  vi.spyOn(document.getElementById("more")!, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(end() - WIDTHS.more!, 0, WIDTHS.more, 40),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

it("gives up what is also elsewhere, one after the other, only as far as it must", () => {
  expect(at(690)).toEqual([]);
  expect(at(689)).toEqual(["tree"]);
  expect(at(540)).toEqual(["tree"]);
  expect(at(530)).toEqual(["three", "tree"]);
  expect(at(300)).toEqual(["one", "two", "three", "tree"]);
  expect(at(240)).toEqual(["chip", "one", "two", "three", "tree"]);
  expect(row).not.toHaveAttribute("data-folded");
  // Not even that is enough: the name gives way before More leaves the page.
  at(200);
  expect(row).toHaveAttribute("data-folded");
  expect(at(690)).toEqual([]);
});

it("hands the keyboard on when what had it has no room", () => {
  document.getElementById("tree")!.focus();
  at(690);
  expect(document.getElementById("tree")).toHaveFocus();
  at(500);
  expect(document.getElementById("more")).toHaveFocus();
});
