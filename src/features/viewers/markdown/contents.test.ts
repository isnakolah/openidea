import { describe, expect, it } from "vitest";
import { contentsEntries, currentEntry, headingsInHtml, readingProgress } from "./contents";
import { documentTitle } from "./markdownDocumentInput";

describe("Contents", () => {
  it("reads headings and their anchors from rendered HTML", () => {
    const html = [
      '<h1 id="user-content-outbox">Outbox</h1><p>x</p><h2 id="user-content-why">Why &amp; how</h2>',
      '<h3 id="user-content-the-dispatcher"><code>OutboxDispatcher</code> loop</h3><h4 id="user-content-d">Deep</h4>',
    ];
    expect(headingsInHtml(html)).toEqual([
      { id: "user-content-outbox", level: 1, text: "Outbox" },
      { id: "user-content-why", level: 2, text: "Why & how" },
      {
        id: "user-content-the-dispatcher",
        level: 3,
        text: "OutboxDispatcher loop",
      },
      { id: "user-content-d", level: 4, text: "Deep" },
    ]);
  });

  it("lists headings down to h3, without a lone title h1, indented from the shallowest", () => {
    const entries = contentsEntries([
      { id: "t", level: 1, text: "Title" },
      { id: "a", level: 2, text: "A" },
      { id: "b", level: 3, text: " B " },
      { id: "c", level: 4, text: "C" },
      { id: "d", level: 2, text: "" },
    ]);
    expect(entries).toEqual([
      { id: "a", level: 2, text: "A", depth: 0 },
      { id: "b", level: 3, text: "B", depth: 1 },
    ]);
  });

  it("keeps h1s when the document has several", () => {
    const entries = contentsEntries([
      { id: "a", level: 1, text: "A" },
      { id: "b", level: 1, text: "B" },
    ]);
    expect(entries.map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("finds the section the reader is in", () => {
    const tops = [0, 400, 900];
    expect(currentEntry([], 0, 0)).toBe(-1);
    expect(currentEntry(tops, 0, 24)).toBe(0);
    expect(currentEntry(tops, 380, 24)).toBe(1);
    expect(currentEntry(tops, 899, 0)).toBe(1);
    expect(currentEntry(tops, 500, 24, true)).toBe(2);
  });

  it("measures reading progress", () => {
    expect(readingProgress(0, 2000, 500)).toBe(0);
    expect(readingProgress(750, 2000, 500)).toBe(0.5);
    expect(readingProgress(5000, 2000, 500)).toBe(1);
    expect(readingProgress(0, 400, 500)).toBe(1);
  });
});

describe("Open as document", () => {
  it("titles the tab from the first heading, else the first line", () => {
    expect(documentTitle("Intro\n\n## The **outbox** pattern\n")).toBe("The outbox pattern");
    expect(documentTitle("\n`Foo` changed.\nMore")).toBe("Foo changed.");
    expect(documentTitle("x".repeat(80))).toHaveLength(60);
  });
});
