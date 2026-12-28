// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  asBefore,
  askedTokens,
  blocks,
  nameOf,
  scopeKeyframes,
  sheetFiles,
  sheetNames,
  sourceOf,
  together,
  tokensSheet,
  withoutTokens,
} from "./sheets.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const stem = (file: string) =>
  path
    .basename(file)
    .replace(/(?:\.module)?\.css$/, "")
    .toLowerCase();

describe("names of sheets", () => {
  it("is the stem, and takes folders in while two files share it", () => {
    const names = sheetNames([
      "src/ui/Button.module.css",
      "src/features/board/parts.module.css",
      "src/features/task/parts.module.css",
      "src/a/list/row.module.css",
      "src/b/list/row.module.css",
      "src/styles/global.css",
      "src/styles/tokens.css",
    ]);
    expect(Object.fromEntries(names)).toEqual({
      "src/ui/Button.module.css": "Button",
      "src/features/board/parts.module.css": "board-parts",
      "src/features/task/parts.module.css": "task-parts",
      "src/a/list/row.module.css": "a-list-row",
      "src/b/list/row.module.css": "b-list-row",
      "src/styles/global.css": "base",
      "src/styles/tokens.css": "tokens",
    });
  });

  it("tells apart what a Mac takes for the same file", () => {
    const names = [...sheetNames(["src/a/Board.module.css", "src/b/board.module.css"]).values()];
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(2);
  });

  it("leaves the names the book uses itself to the book", () => {
    expect(sheetNames(["src/features/code/editor.css"]).get("src/features/code/editor.css")).toBe("code-editor");
  });

  it("gives every sheet of the product a name of its own, the double stems too", () => {
    const files = sheetFiles(ROOT);
    const names = sheetNames(files);
    const count = new Map<string, number>();
    for (const file of files) count.set(stem(file), (count.get(stem(file)) ?? 0) + 1);
    const double = files.filter((file) => count.get(stem(file))! > 1);

    expect(new Set(double.map(stem)).size).toBeGreaterThanOrEqual(20);
    expect(names.size).toBe(files.length);
    expect(new Set([...names.values()].map((name) => name.toLowerCase())).size).toBe(files.length);
    for (const file of double) expect(names.get(file), file).toMatch(/-/);
    for (const name of names.values()) expect(name).toMatch(/^[A-Za-z][\w-]*$/);
    for (const name of names.values()) expect(name).not.toContain("__");
  });
});

describe("where a sheet is from", () => {
  it("never says where the checkout is", () => {
    expect(sourceOf("/home/noor/orders/src/ui/Button.module.css?used", "/home/noor/orders/")).toBe(
      "src/ui/Button.module.css",
    );
    expect(
      sourceOf(
        "/home/noor/orders/node_modules/.pnpm/katex@0.16/node_modules/katex/dist/katex.css",
        "/home/noor/orders",
      ),
    ).toBe("katex/dist/katex.css");
  });

  it("calls a package's sheet after the package, and the page's own one nothing", () => {
    const names = sheetNames(["src/ui/Button.module.css"]);
    expect(nameOf("src/ui/Button.module.css", names)).toBe("Button");
    expect(nameOf("katex/dist/katex.min.css", names)).toBe("lib-katex");
    expect(nameOf("@xterm/xterm/css/xterm.css", names)).toBe("lib-xterm-xterm");
    expect(nameOf("editor", names)).toBe("editor");
    expect(nameOf("", names)).toBeNull();
  });
});

describe("the text of a sheet", () => {
  const rule = (name: string) => `.${name} {\n  color: red;\n}\n`;
  const sheet = (source: string, ...rules: string[]) => ({ source, css: rules.map(rule).join(""), pictures: [] });

  it("puts the sheets of all screens in one order, and their rules together once", () => {
    const all = together([
      [sheet("a", "x"), sheet("c", "y")],
      [sheet("a", "x", "z"), sheet("b", "w"), sheet("c", "y")],
    ]);
    expect(all.map((one) => one.source)).toEqual(["a", "b", "c"]);
    expect(all[0]!.css).toBe(rule("x") + rule("z"));
  });

  it("keeps the order the book has, with what is new behind the one it follows", () => {
    expect(asBefore(["c", "new", "a"], ["a", "gone", "b", "c"])).toEqual(["a", "c", "new"]);
    expect(asBefore(["b", "a"], [])).toEqual(["b", "a"]);
    expect(asBefore(["B", "A"], ["a", "b"], (one) => one.toLowerCase())).toEqual(["A", "B"]);
  });

  it("knows where a rule ends, also one with rules in it", () => {
    const media = `@media print {\n  .a {\n    color: red;\n  }\n}\n`;
    expect(blocks(media + rule("b"))).toEqual([media, rule("b")]);
  });

  it("leaves tokens and fonts to the files they have", () => {
    const css =
      `:root,\nhtml[data-theme="light"] {\n  --accent: blue;\n  font-size: 13px;\n}\n` +
      `:root {\n  --only: 1px;\n}\n@font-face {\n  font-family: "X";\n}\n.card {\n  --own: 2px;\n}\n`;
    expect(withoutTokens(css)).toBe(
      `:root,\nhtml[data-theme="light"] {\n  font-size: 13px;\n}\n.card {\n  --own: 2px;\n}\n`,
    );
  });

  it("gives a movement the sheet's name, with what uses it", () => {
    const css = `@keyframes spin {\n  0% {\n    top: 0px;\n  }\n}\n.a {\n  animation: 1s linear spin;\n}\n.spin {\n  color: red;\n}\n`;
    expect(scopeKeyframes(css, "base")).toBe(
      `@keyframes base__spin {\n  0% {\n    top: 0px;\n  }\n}\n.a {\n  animation: 1s linear base__spin;\n}\n.spin {\n  color: red;\n}\n`,
    );
    const done = `@keyframes Button__in {\n  0% {\n    top: 0px;\n  }\n}\n`;
    expect(scopeKeyframes(done, "Button")).toBe(done);
  });

  it("lists the tokens a text asks for and writes them sorted", () => {
    expect(askedTokens("a: var(--b); c: calc(1px + var( --a, var(--b)))")).toEqual(["--a", "--b"]);
    expect(tokensSheet({ "--b": "1px", "--a": `"X",\n  serif` })).toBe(`:root {\n  --a: "X", serif;\n  --b: 1px;\n}\n`);
  });
});
