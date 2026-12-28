// @vitest-environment node
import { describe, expect, it } from "vitest";
import { freeId, IDEA, layOut, slug, type CanvasFile, type LaidBoard } from "./layout.ts";

const board = (name: string, title = name): LaidBoard => ({ name, title, size: { width: 780, height: 480 } });
const at = (x: number, y: number, more: object = {}) => ({ x, y, w: 1440, h: 900, ...more });
const title = (y: number, text: string, more: object = {}) => ({ kind: "title1", x: 0, y, text, ...more });

describe("a canvas becomes pages", () => {
  const canvas: CanvasFile = {
    title: "Azure view",
    pages: [
      { id: "live", name: "Live" },
      { id: "empty", name: "Empty" },
      { id: "popups", name: "Popups" },
    ],
    boards: {
      "Second.dc.html": at(1520, 0, { page: "live", title: "The second, in full" }),
      "First.dc.html": at(0, 0, { page: "live", title: "First" }),
      "Below.dc.html": at(0, 1500, { page: "live", h: 1100 }),
      "Hover.dc.html": at(0, 0, { page: "popups" }),
    },
    notes: {
      b: title(1200, "Run and react", { page: "live" }),
      a: title(-300, "The system", { page: "live" }),
    },
  };
  const boards = ["Below", "Hover", "Second", "First"].map((name) => board(name));

  it("makes a page of each board, in the order of the canvas, grouped by its canvas page", () => {
    const { pages } = layOut(canvas, boards);
    expect(pages.map((page) => [page.group, page.board])).toEqual([
      ["Live", "First"],
      ["Live", "Second"],
      ["Live", "Below"],
      ["Popups", "Hover"],
    ]);
    expect(pages[1]).toEqual({
      board: "Second",
      title: "Second",
      group: "Live",
      rows: [{ id: "the-system", title: "The system" }],
      frames: [
        {
          board: "Second",
          id: "second",
          title: "Second",
          caption: "The second, in full",
          row: "the-system",
          width: 1440,
          height: 900,
        },
      ],
    });
    expect(pages[2]!.rows).toEqual([{ id: "run-and-react", title: "Run and react" }]);
    expect(pages[3]!.rows).toEqual([]);
  });

  it("puts all pages in one group when it is told its name, and says what the group is about on each", () => {
    const { pages } = layOut(canvas, boards, { group: "Azure", why: "The second round." });
    expect(new Set(pages.map((page) => page.group))).toEqual(new Set(["Azure"]));
    expect(pages.map((page) => page.frames[0]!.caption)).toEqual([
      "The second round.",
      "The second, in full The second round.",
      "The second round.",
      "The second round.",
    ]);
  });

  it("keeps the boards of a choice on one page, where the plan stood, with a letter for each", () => {
    const choice = {
      question: "Which one?",
      options: [
        { board: "Second", title: "A map", tradeoff: "Wide." },
        { board: "Below", title: "Lanes", tradeoff: "Long." },
      ],
    };
    const options = { choices: [choice], ideas: ["Run and react"], why: "Why." };
    const { pages } = layOut(canvas, boards, options);
    expect(pages.map((page) => page.board)).toEqual(["First", "Second", "Hover"]);
    const [first, page] = pages;
    expect(first).not.toHaveProperty("choice");
    expect(first!.frames[0]).not.toHaveProperty("option");
    expect(page!.title).toBe("Second");
    expect(page!.choice).toEqual({
      question: "Which one?",
      options: [
        { letter: "A", title: "A map", tradeoff: "Wide." },
        { letter: "B", title: "Lanes", tradeoff: "Long." },
      ],
    });
    expect(page!.rows.map((row) => row.title)).toEqual(["The system", "Run and react"]);
    // The letter says it is an option, so no caption has to call it an idea.
    expect(page!.frames.map(({ board: name, option, caption }) => [name, option, caption])).toEqual([
      ["Second", "A", "The second, in full Why."],
      ["Below", "B", undefined],
    ]);
    const lonely = boards.filter(({ name }) => name !== "Below");
    expect(() => layOut(canvas, lonely, options)).toThrow("Below is an option of a choice and not among the boards");
  });

  it("makes a row of each named section, with what is inside its box", () => {
    const sections: CanvasFile = {
      boards: { "In.dc.html": at(0, 0), "Beside.dc.html": at(5000, 0) },
      notes: { s: { kind: "section", x: -80, y: -80, w: 1600, h: 1060, name: "The task page" } },
    };
    const [inside, beside] = layOut(sections, [board("In"), board("Beside")]).pages;
    expect(inside!.rows).toEqual([{ id: "the-task-page", title: "The task page" }]);
    expect(inside!.frames[0]!.row).toBe("the-task-page");
    expect(beside!.rows).toEqual([]);
    expect(beside!.frames[0]).not.toHaveProperty("row");
  });

  it("calls an idea an idea, and takes a board that is not on the canvas at its own size", () => {
    const ideas: CanvasFile = { boards: { "One.dc.html": at(0, 0) }, notes: { t: title(-100, "Ideas") } };
    const { pages } = layOut(ideas, [board("One"), board("NotPlaced")], { ideas: ["Ideas"] });
    expect(pages.map((page) => page.frames)).toEqual([
      [{ board: "One", id: "one", title: "One", caption: IDEA, row: "ideas", width: 1440, height: 900 }],
      [{ board: "NotPlaced", id: "not-placed", title: "NotPlaced", width: 780, height: 480 }],
    ]);
  });

  it("calls a single board an idea when it stands among others that are none", () => {
    const { pages } = layOut(null, [board("Hover"), board("HoverIdea")], { ideas: ["HoverIdea"] });
    expect(pages.map((page) => page.frames[0]!.caption)).toEqual([undefined, IDEA]);
  });

  it("works without a canvas", () => {
    const { pages } = layOut(null, [board("DeepLinks", "Deep links")]);
    expect(pages).toEqual([
      {
        board: "DeepLinks",
        title: "Deep links",
        group: "Boards",
        rows: [],
        frames: [{ board: "DeepLinks", id: "deep-links", title: "Deep links", width: 780, height: 480 }],
      },
    ]);
  });

  it("gives a short note to the nearest board and lists a long one", () => {
    const long = "word ".repeat(60).trim();
    const noted: CanvasFile = {
      boards: { "Left.dc.html": at(0, 0), "Right.dc.html": at(1520, 0) },
      notes: { near: { x: 3000, y: 100, text: "Drawn\ntwice." }, long: { x: 0, y: 0, text: long } },
    };
    const { pages, dropped } = layOut(noted, [board("Left"), board("Right")]);
    expect(pages.map((page) => page.frames[0]!.caption)).toEqual([undefined, "Drawn twice."]);
    expect(dropped).toEqual([long]);
  });
});

it.each([
  ["Azure view: Live in the board", "azure-view-live-in-the-board"],
  ["PrDocked", "pr-docked"],
  ["Asset2D", "asset2d"],
  ["Überblick — état", "uberblick-etat"],
  ["即将", "page"],
  ["a".repeat(80), "a".repeat(64)],
])("makes an id of %s", (text, id) => {
  expect(slug(text, "page")).toBe(id);
});

it("numbers an id that is taken", () => {
  const taken = new Set<string>();
  expect([freeId("bar", taken), freeId("bar", taken), freeId("bar", taken)]).toEqual(["bar", "bar-2", "bar-3"]);
});
