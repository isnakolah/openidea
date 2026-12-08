import { describe, expect, it } from "vitest";
import { indexText, lineTarget, locateLines, locateQuote, offsetsOf, quoteAt, rangeAt } from "./anchor";

const doc = "The cache keeps entries for an hour. Old entries are dropped on the next read. The cache is shared.";

describe("locateQuote", () => {
  it("finds an unchanged quote in place", () => {
    const start = doc.indexOf("Old entries");
    const q = quoteAt(doc, start, start + 11);
    expect(locateQuote(doc, q)).toEqual({ status: "found", start, end: start + 11 });
  });

  it("follows the words when text is inserted before them", () => {
    const start = doc.indexOf("dropped");
    const q = quoteAt(doc, start, start + 7);
    const edited = `Intro paragraph added above. ${doc}`;
    expect(locateQuote(edited, q)).toEqual({ status: "found", start: start + 29, end: start + 36 });
  });

  it("picks the repeat whose surroundings match, not just the first", () => {
    const second = doc.lastIndexOf("The cache");
    const q = quoteAt(doc, second, second + 9);
    const at = locateQuote(`Note. ${doc}`, q);
    expect(at).toEqual({ status: "found", start: second + 6, end: second + 15 });
  });

  it("doesn't jump when the words are gone, and suggests the nearest text", () => {
    const start = doc.indexOf("dropped on the next read");
    const q = quoteAt(doc, start, start + 24);
    const edited = doc.replace("dropped on the next read", "removed by a background sweep");
    const at = locateQuote(edited, q);
    expect(at.status).toBe("gone");
    if (at.status === "gone") expect(at.nearest?.text).toContain("removed by a background sweep");
  });

  it("has nothing to suggest when the whole passage went away", () => {
    const q = quoteAt(doc, 0, 12);
    expect(locateQuote("Completely different words here.", q)).toMatchObject({ status: "gone" });
  });
});

describe("locateLines", () => {
  const lines = ["fn main() {", "    let a = 1;", "    let b = 2;", "    println!(a + b);", "}"];

  it("finds unchanged lines in place", () => {
    expect(locateLines(lines, lineTarget(lines, 1, 2))).toEqual({ status: "found", start: 1, end: 2 });
  });

  it("follows the commented line when lines are inserted above", () => {
    const t = lineTarget(lines, 2, 2);
    const edited = ["// header", "", ...lines];
    expect(locateLines(edited, t)).toEqual({ status: "found", start: 4, end: 4 });
  });

  it("reports a rewritten line as gone, nearest between its old neighbours", () => {
    const t = lineTarget(lines, 2, 2);
    const edited = [...lines];
    edited[2] = "    let b = compute();";
    expect(locateLines(edited, t)).toEqual({
      status: "gone",
      nearest: { start: 2, end: 2, text: "    let b = compute();" },
    });
  });

  it("clamps targets to the document", () => {
    expect(lineTarget(lines, 9, 3)).toMatchObject({ start: 3, end: 4, text: "}" });
  });
});

describe("DOM text index", () => {
  it("maps offsets to ranges and back across elements", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Hello <b>bold</b> world</p><p>Second</p>";
    const index = indexText(root);
    expect(index.text).toBe("Hello bold worldSecond");
    const range = rangeAt(index, 6, 16)!;
    expect(range.toString()).toBe("bold world");
    expect(offsetsOf(index, root, range)).toEqual({ start: 6, end: 16 });
  });
});
