// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { refusals, takeIn, type Told } from "./taken.ts";

const FINE: Told = { good: true, said: "2 frames, 2 states: 0 new, 0 changed, 0 gone. 0 files written." };
const REFUSED: Told = {
  good: false,
  said: [
    "1 frames, 1 states: 1 new, 0 changed, 0 gone. 3 files written.",
    "  new work-board/bar/usual",
    "Not taken: drawings/windows/welcome.narrow.html:12  somebody's home folder",
    "Not taken: styles/board.css:3  a mail address that is not at example.com",
  ].join("\n"),
};

describe("what the book answers", () => {
  it("names each screen that was refused with its finding, and what is no screen without one", () => {
    expect(refusals(REFUSED)).toEqual([
      { screen: "windows/welcome", why: "drawings/windows/welcome.narrow.html:12  somebody's home folder" },
      { screen: null, why: "styles/board.css:3  a mail address that is not at example.com" },
    ]);
    expect(refusals(FINE)).toEqual([]);
  });

  it("is an error when nothing could be taken at all", () => {
    expect(() => refusals({ good: false, said: "drop.json can't be read" })).toThrow("drop.json can't be read");
  });
});

describe("handing a drop over", () => {
  const screens = ["work-board/bar", "windows/welcome"];

  it("lets nothing leave the book when something was refused", () => {
    const take = vi.fn(() => REFUSED);
    expect(takeIn(take, screens, true)).toHaveLength(2);
    expect(take.mock.calls).toEqual([[screens]]);
  });

  it("removes what has left the product once all of a full run is in", () => {
    const take = vi.fn(() => FINE);
    expect(takeIn(take, screens, true)).toEqual([]);
    expect(take.mock.calls).toEqual([[screens], [null]]);
  });

  it("takes a part of the screens once, and none not at all", () => {
    const take = vi.fn(() => FINE);
    takeIn(take, screens, false);
    takeIn(take, [], true);
    expect(take.mock.calls).toEqual([[screens]]);
  });
});
