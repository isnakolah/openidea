import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { ideaChunks, chunkLines, type IgnorePolicy } from "@/features/vcs/diffOptions";
import type { DiffLines } from "@/features/vcs/diffViewerProviders";
import { diffMarkdownBlocks, diffRows, foldRows, unchangedFolds } from "./renderedDiff";

/** The differences that the text diff has, as the viewer hands them over. */
function changesOf(before: string, after: string, ignore: IgnorePolicy = "none"): DiffLines[] {
  const [a, b] = [before, after].map((t) => Text.of(t.split("\n"))) as [Text, Text];
  return ideaChunks(a, b, ignore, "none").map((c) => {
    const { fromA, toA, fromB, toB } = chunkLines(c, a, b);
    return { left: [fromA, toA], right: [fromB, toB] };
  });
}

const mark = (el: Element, { change, differences }: { change: string; differences: readonly number[] | null }) =>
  el.setAttribute("data-change", `${change} ${differences?.join("-")}`);

const blocksOf = (before: string, after: string, ignore?: IgnorePolicy) =>
  diffMarkdownBlocks(before, after, changesOf(before, after, ignore));
const rowsOf = (before: string, after: string) => diffRows(before, after, changesOf(before, after), mark);

/** The marked elements of a row's HTML. */
function marksIn(html: string) {
  const el = document.createElement("div");
  el.innerHTML = html;
  return [...el.querySelectorAll("[data-change]")].map((e) => [e.getAttribute("data-change"), e.textContent!.trim()]);
}

describe("diffMarkdownBlocks", () => {
  const before = "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n";
  const after = "# Title\n\nFirst paragraph, edited.\n\nSecond paragraph.\n\n- new item\n";

  it("marks the blocks that the text diff's differences are in, removals first", () => {
    const blocks = blocksOf(before, after);
    expect(blocks.map((b) => [b.change, b.source, b.differences])).toEqual([
      ["same", "# Title", null],
      ["removed", "First paragraph.", [0, 0]],
      ["added", "First paragraph, edited.", [0, 0]],
      ["same", "Second paragraph.", null],
      ["added", "- new item", [1, 1]],
    ]);
    expect(blocks[1]!.line).toBe(2);
    expect(blocks[4]!.line).toBe(6);
  });

  it("shows a paragraph that lost its last line as changed", () => {
    expect(blocksOf("One\ntwo\n\nEnd\n", "One\n\nEnd\n").map((b) => [b.change, b.source])).toEqual([
      ["removed", "One\ntwo"],
      ["added", "One"],
      ["same", "End"],
    ]);
  });

  it("keeps blocks between changes, and handles a side without any", () => {
    expect(blocksOf("x\n\na\n\ny\n\nb\n", "a\n\nz\n\nb\n\nw\n").map((b) => `${b.change} ${b.source}`)).toEqual([
      "removed x",
      "same a",
      "removed y",
      "added z",
      "same b",
      "added w",
    ]);
    expect(blocksOf("", "a\n\nb\n").map((b) => b.change)).toEqual(["added", "added"]);
  });

  it("ignores the whitespace that the text diff ignores", () => {
    const [a, b] = ["Some  text\n\nEnd\n", "Some text\n\nEnd\n"];
    expect(blocksOf(a, b).map((x) => x.change)).toEqual(["removed", "added", "same"]);
    expect(blocksOf(a, b, "whitespace").map((x) => x.change)).toEqual(["same", "same"]);
  });

  it("holds every difference of a block that several are in", () => {
    const [a, b] = ["one\ntwo\nthree\nfour\nfive\n", "1\ntwo\nthree\nfour\n5\n"];
    expect(changesOf(a, b)).toHaveLength(2);
    expect(blocksOf(a, b).map((x) => x.differences)).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });
});

describe("diffRows", () => {
  it("renders each block sanitized", () => {
    const rows = rowsOf("", 'Hi <img src="x" onerror="alert(1)">\n\n## Next\n');
    expect(rows.map((r) => r.change)).toEqual(["added", "added"]);
    expect(rows[0]!.html).toContain("Hi");
    expect(rows[0]!.html).not.toContain("onerror");
    expect(rows[1]!.html).toMatch(/<h2[^>]*>Next<\/h2>/);
  });

  it("marks the changed rows of a table, not the table twice", () => {
    const table = (...rows: string[]) => ["| A | B |", "| --- | --- |", ...rows, ""].join("\n");
    const rows = rowsOf(table("| 1 | x |", "| 2 | y |", "| 3 | z |"), table("| 1 | x |", "| 2 | Y |", "| 3 | z |"));
    expect(rows.map((r) => r.change)).toEqual(["parts"]);
    expect(marksIn(rows[0]!.html).map(([change, text]) => [change, text!.replace(/\s+/g, " ")])).toEqual([
      ["removed 0-0", "2 y"],
      ["added 0-0", "2 Y"],
    ]);
  });

  it("marks the changed items of a list, which keep their numbers", () => {
    const rows = rowsOf("1. one\n2. two\n3. three\n", "1. one\n2. three\n3. four\n");
    expect(rows.map((r) => r.change)).toEqual(["parts"]);
    expect(rows[0]!.html).toMatch(/<li[^>]*value="2"[^>]*>two/);
    expect(marksIn(rows[0]!.html).map((m) => m[1])).toContain("four");
  });

  it("shows two tables when the header changed", () => {
    const rows = rowsOf("| A |\n| --- |\n| 1 |\n", "| B |\n| --- |\n| 1 |\n");
    expect(rows.map((r) => r.change)).toEqual(["removed", "added"]);
  });

  it("says where a change is that the document does not show, so that each difference can be counted", () => {
    const rows = rowsOf("One [a]\n\n[a]: https://a.example\n\nTwo\n", "One [a]\n\n[a]: https://b.example\n\nTwo\n");
    expect(rows.map((r) => [r.change, r.differences])).toEqual([
      ["same", null],
      ["unseen", [0, 0]],
      ["same", null],
    ]);
  });
});

describe("folds", () => {
  const paragraphs = (n: number, name: string) => Array.from({ length: n }, (_, i) => `${name} ${i}`);
  const text = (...parts: string[][]) => `${parts.flat().join("\n\n")}\n`;

  it("folds what is between the changes and keeps a block beside each", () => {
    const [top, middle, end] = [paragraphs(6, "Top"), paragraphs(8, "Middle"), paragraphs(6, "End")];
    const [a, b] = [text(top, ["old"], middle, ["old too"], end), text(top, ["new"], middle, ["new too"], end)];
    const rows = rowsOf(a, b);
    const folds = foldRows(rows, changesOf(a, b), () => false, b.split("\n").length);
    const shown = rows.filter((_, i) => !folds.some((f) => f.from <= i && i < f.to)).map((r) => r.html);
    expect(shown.map((h) => h.replace(/<[^>]+>|\n/g, ""))).toEqual([
      "Top 5",
      "old",
      "new",
      "Middle 0",
      "Middle 7",
      "old too",
      "new too",
      "End 0",
    ]);
    expect(folds.map((f) => f.lines)).toEqual([10, 12, 10]);
  });

  it("does not fold a block that something stands under", () => {
    const top = paragraphs(20, "Top");
    const [a, b] = [text(top, ["old"]), text(top, ["new"])];
    const rows = rowsOf(a, b);
    const folds = foldRows(rows, changesOf(a, b), (row) => row.html.includes("Top 10"), b.split("\n").length);
    expect(folds.some((f) => f.from <= 10 && 10 < f.to)).toBe(false);
    expect(folds).toHaveLength(2);
  });

  it("leaves a few lines alone, and folds a long block beside a change", () => {
    const row = (line: number, endLine: number, open = false) => ({ line, endLine, open });
    expect(unchangedFolds([row(0, 1), row(2, 3), row(4, 5, true)], 5)).toEqual([]);
    expect(unchangedFolds([row(0, 40), row(41, 42, true)], 42)).toEqual([{ from: 0, to: 1, lines: 41 }]);
    // Without a change everything folds, as in the text diff.
    expect(unchangedFolds([row(0, 1), row(2, 9)], 10)).toEqual([{ from: 0, to: 2, lines: 10 }]);
  });
});
