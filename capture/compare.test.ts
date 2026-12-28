// @vitest-environment node
import { describe, expect, it } from "vitest";
import { changes, difference, isSameDrawing, isSamePage, movedRule, type Pixels } from "./compare.ts";

const picture = (width: number, height: number, colour: (x: number, y: number) => number): Pixels => {
  const data: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(colour(x, y), 0, 0, 255);
  return { width, height, data };
};

describe("two pictures", () => {
  it("are the same when no colour is far off", () => {
    expect(
      difference(
        picture(10, 10, () => 100),
        picture(10, 10, () => 110),
      ),
    ).toBe(0);
  });

  it("differ by the part that is not the same", () => {
    expect(
      difference(
        picture(10, 10, () => 0),
        picture(10, 10, (x) => (x === 0 ? 255 : 0)),
      ),
    ).toBeCloseTo(0.1);
  });

  it("may be off by one pixel, and not by two", () => {
    const line = (at: number) => picture(10, 10, (x) => (x === at ? 255 : 0));
    expect(difference(line(4), line(5))).toBe(0);
    expect(difference(line(4), line(6))).toBeCloseTo(0.2);
  });

  it("differ where only one of them has something", () => {
    expect(
      difference(
        picture(10, 10, () => 0),
        picture(10, 5, () => 0),
      ),
    ).toBeCloseTo(0.5);
  });
});

describe("two drawings", () => {
  const card = (width: number, text = "Card") => `<div style="width: ${width}px">${text} 120</div>`;

  it("may differ by two pixels in an inline style, and not by three", () => {
    expect(isSameDrawing(card(120), card(122))).toBe(true);
    expect(isSameDrawing(card(120), card(123))).toBe(false);
  });

  it("may not differ in a text or a class", () => {
    expect(isSameDrawing(card(120), card(120, "Cart"))).toBe(false);
    expect(isSameDrawing(`<p class="a1">x</p>`, `<p class="a2">x</p>`)).toBe(false);
  });

  it("may show another picture of a canvas", () => {
    expect(isSameDrawing(`<img src="book:pictures/aa.png">`, `<img src="book:pictures/bb.png">`)).toBe(true);
  });
});

describe("two pages", () => {
  const page = (height: number, y: number, title = "Bar") =>
    `{\n  "frames": [\n    {\n      "title": "${title}",\n      "y": ${y},\n      "height": ${height}\n    }\n  ]\n}\n`;

  it("may have a frame 2 px higher, and all that follows lower", () => {
    expect(isSamePage(page(40, 100), page(42, 130))).toBe(true);
    expect(isSamePage(page(40, 100), page(43, 100))).toBe(false);
  });

  it("may not have another title", () => {
    expect(isSamePage(page(40, 100), page(40, 100, "Card"))).toBe(false);
  });
});

it("says what is new, changed and gone", () => {
  const before = new Map([
    ["a", "1"],
    ["b", "1"],
    ["c", "1"],
  ]);
  const after = new Map([
    ["b", "1"],
    ["c", "2"],
    ["d", "1"],
  ]);
  expect(changes(before, after)).toEqual({ new: ["d"], changed: ["c"], gone: ["a"] });
  expect(changes(before, after, () => true).changed).toEqual([]);
});

describe("the order of a sheet's rules", () => {
  const rule = (name: string, gap = 1) => `.${name} {\n  gap: ${gap}px;\n}\n`;
  const before = rule("base") + rule("old") + rule("theme");

  it("is the same with rules that are new, changed or gone", () => {
    expect(movedRule(before, rule("new") + rule("base", 2) + rule("theme") + rule("last"))).toBeNull();
    expect(movedRule("", before)).toBeNull();
  });

  it("is another one when a shared rule moved", () => {
    expect(movedRule(before, rule("theme") + rule("base"))).toBe(".theme {");
  });
});
