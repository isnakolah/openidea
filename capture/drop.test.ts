// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { inBookOrder, writeDrop, type Drop, type Shot, type Taken } from "./drop.ts";
import type { Screen } from "./screens/screen.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const names = new Map([
  ["src/styles/global.css", "base"],
  ["src/board/board.module.css", "board"],
]);
let folder = "";
beforeEach(() => {
  folder = mkdtempSync(path.join(os.tmpdir(), "drop-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

const screen = (id: string, more: Partial<Screen> = {}): Screen => ({
  id,
  group: "factory",
  page: "Work Board",
  title: "Bar",
  size: { width: 1400, height: 900 },
  open: async () => {},
  states: [],
  ...more,
});

const shot = (state: string, more: Partial<Shot> = {}): Shot => ({
  state,
  title: state,
  html: `<div class="board__bar" style="gap:var(--space-2)">${state}</div>`,
  width: 980,
  height: 40,
  pictures: [],
  icons: [{ name: "add", svg: `<svg data-icon="add" viewBox="0 0 16 16"></svg>` }],
  sheets: [
    {
      source: "src/styles/global.css",
      css: `:root {\n  --accent: red;\n}\nbody {\n  color: var(--fg);\n}\n`,
      pictures: [],
    },
    { source: "", css: `.mine {\n  top: 0px;\n}\n`, pictures: [] },
    { source: `${ROOT}/src/board/board.module.css`, css: `.board__bar {\n  color: var(--accent);\n}\n`, pictures: [] },
  ],
  tokens: { "--space-2": "8px", "--fg": "white", "--accent": "blue", "--unused": "1px" },
  ...more,
});

const write = (taken: Taken[], full = true) => writeDrop(taken, { root: ROOT, folder, names, full });
const read = (file: string) => readFileSync(path.join(folder, file), "utf8");

it("writes pages, frames and states in the order of the list, with a size only where it differs", () => {
  const drop = write([
    {
      screen: screen("work-board/bar", { row: "The board", caption: "Above the board." }),
      shots: [shot("usual"), shot("narrow", { width: 400 })],
    },
    { screen: screen("work-board/card", { title: "Card" }), shots: [shot("usual")] },
  ]);
  expect(drop.pages).toEqual([
    {
      id: "work-board",
      title: "Work Board",
      group: { id: "factory", title: "Software Factory" },
      rows: [{ id: "the-board", title: "The board" }],
    },
  ]);
  expect(drop.frames.map((frame) => frame.id)).toEqual(["work-board/bar", "work-board/card"]);
  expect(drop.frames[0]).toEqual({
    id: "work-board/bar",
    title: "Bar",
    caption: "Above the board.",
    row: "the-board",
    width: 980,
    height: 40,
    states: [
      { id: "usual", title: "usual", file: "drawings/work-board/bar.usual.html" },
      { id: "narrow", title: "narrow", file: "drawings/work-board/bar.narrow.html", width: 400 },
    ],
  });
  expect(read("drawings/work-board/bar.usual.html")).toContain(">usual</div>");
  expect(JSON.parse(read("drop.json")) as Drop).toEqual(drop);
});

it("writes the product's sheets in order, with only the tokens somebody uses", () => {
  const drop = write([{ screen: screen("work-board/bar"), shots: [shot("usual")] }]);
  expect(drop.sheets.map((sheet) => sheet.name)).toEqual(["tokens", "fonts", "base", "board"]);
  expect(read("styles/tokens.css")).toBe(`:root {\n  --accent: blue;\n  --fg: white;\n  --space-2: 8px;\n}\n`);
  expect(read("styles/base.css")).toBe(`body {\n  color: var(--fg);\n}\n`);
});

it("brings the two fonts by the book's own address", () => {
  const drop = write([{ screen: screen("work-board/bar"), shots: [shot("usual")] }]);
  expect(drop.fonts).toHaveLength(2);
  for (const { file, name } of drop.fonts) {
    expect(existsSync(path.join(folder, file))).toBe(true);
    expect(read("styles/fonts.css")).toContain(`url("book:fonts/${name}")`);
  }
  expect(read("styles/fonts.css")).not.toContain("@fontsource");
  expect(read("styles/fonts.css").match(/@font-face/g)).toHaveLength(2);
});

it("makes a component of a part, and keeps an icon and a picture once", () => {
  const dot = { name: "aabb.png", base64: "AAEC" };
  const part = screen("parts/button", {
    group: "parts",
    page: "Parts",
    title: "Button",
    component: "src/ui/Button.tsx",
  });
  const drop = write([
    { screen: part, shots: [shot("usual", { pictures: [dot] }), shot("small", { pictures: [dot] })] },
  ]);
  expect(drop.entries).toEqual([
    {
      id: "parts-button",
      kind: "component",
      name: "Button",
      state: "inUse",
      frame: "parts/button",
      path: "src/ui/Button.tsx",
    },
  ]);
  expect(drop.frames[0]!.entry).toBe("parts-button");
  expect(drop.icons).toEqual([{ name: "add", file: "icons/add.svg" }]);
  expect([...readFileSync(path.join(folder, drop.pictures[0]!.file))]).toEqual([0, 1, 2]);
});

it("leaves nothing of an earlier run in the folder", () => {
  write([{ screen: screen("work-board/old"), shots: [shot("usual")] }]);
  expect(write([{ screen: screen("work-board/bar"), shots: [shot("usual")] }], false).full).toBe(false);
  expect(existsSync(path.join(folder, "drawings/work-board/old.usual.html"))).toBe(false);
});

it("finds the editor's rules in the book as the book writes them", () => {
  const rule = (head: string) => `${head} {\n  color: red;\n}\n`;
  const inBook = [
    `/* editor */\n${rule(".a")}`,
    rule('.b:hover, .b[data-shown~="hover"]'),
    '@media print {\n  .c:focus, .c[data-shown~="focus"] {\n    color: red;\n  }\n}\n',
    rule(".d, .e"),
  ];
  writeFileSync(path.join(folder, "editor.css"), inBook.join(""));
  const [a, b, c, d] = [
    rule(".a"),
    rule(".b:hover"),
    "@media print {\n  .c:focus {\n    color: red;\n  }\n}\n",
    rule(".d,\n.e"),
  ] as const;
  const [sheet] = inBookOrder([{ name: "editor", source: "editor", css: d + c + b + a }], folder);
  expect(sheet!.css).toBe(a + b + c + d);
});
