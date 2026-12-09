import { describe, expect, it } from "vitest";
import { diffBlockKeys, diffMarkdownBlocks, sanitizeDiffBlocks } from "./renderedDiff";

const script = (a: string[], b: string[]) => diffBlockKeys(a, b).map((op) => `${op.change[0]}${op.index}`);

describe("diffBlockKeys", () => {
  it("keeps equal lists", () => {
    expect(script(["a", "b"], ["a", "b"])).toEqual(["s0", "s1"]);
  });

  it("marks inserted, removed and replaced blocks, removals first", () => {
    expect(script(["a", "c"], ["a", "b", "c"])).toEqual(["s0", "a1", "s2"]);
    expect(script(["a", "b", "c"], ["a", "c"])).toEqual(["s0", "r1", "s1"]);
    expect(script(["a", "b", "c"], ["a", "x", "c"])).toEqual(["s0", "r1", "a1", "s2"]);
  });

  it("finds blocks kept between changes", () => {
    expect(script(["x", "a", "y", "b"], ["a", "z", "b", "w"])).toEqual(["r0", "s0", "r2", "a1", "s2", "a3"]);
  });

  it("handles a side with no blocks", () => {
    expect(script([], ["a", "b"])).toEqual(["a0", "a1"]);
    expect(script(["a"], [])).toEqual(["r0"]);
  });
});

describe("diffMarkdownBlocks", () => {
  const before = "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n";
  const after = "# Title\n\nFirst paragraph, edited.\n\nSecond paragraph.\n\n- new item\n";

  it("compares the rendered blocks by their source", () => {
    const blocks = diffMarkdownBlocks(before, after);
    expect(blocks.map((b) => [b.change, b.source])).toEqual([
      ["same", "# Title"],
      ["removed", "First paragraph."],
      ["added", "First paragraph, edited."],
      ["same", "Second paragraph."],
      ["added", "- new item"],
    ]);
    expect(blocks[1]!.line).toBe(2);
    expect(blocks[4]!.line).toBe(6);
  });

  it("renders each block sanitized", () => {
    const blocks = diffMarkdownBlocks("", 'Hi <img src="x" onerror="alert(1)">\n\n## Next\n');
    const html = sanitizeDiffBlocks(blocks);
    expect(blocks.map((b) => b.change)).toEqual(["added", "added"]);
    expect(html[0]).toContain("Hi");
    expect(html[0]).not.toContain("onerror");
    expect(html[1]).toMatch(/<h2[^>]*>Next<\/h2>/);
  });
});
