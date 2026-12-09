import { describe, expect, it } from "vitest";
import type { AdoThread, LineHunk } from "@/platform/ipc";
import { mapOldLine, placeThreads, relativeTo } from "./anchors";

const hunk = (start: number, lines: number, oldStart: number, oldLines: number): LineHunk => ({
  kind: lines === 0 ? "deleted" : oldLines === 0 ? "added" : "modified",
  start,
  lines,
  oldStart,
  oldLines,
  oldText: "",
});

function thread(id: number, path: string, line: number | null, extra: Partial<AdoThread> = {}): AdoThread {
  return {
    id,
    status: "active",
    anchor: {
      path,
      right: line === null ? null : { line, col: 0, endLine: line, endCol: 10 },
      left: line === null ? { line: 3, col: 0, endLine: 3, endCol: 1 } : null,
    },
    comments: [],
    system: false,
    publishedAt: "",
    updatedAt: "",
    iterations: null,
    webUrl: "",
    ...extra,
  };
}

describe("mapOldLine", () => {
  it("keeps lines when nothing changed", () => {
    expect(mapOldLine([], 41)).toBe(41);
  });

  it("shifts lines below added and deleted lines", () => {
    // Two lines added at 10, three deleted at old 20.
    const hunks = [hunk(10, 2, 10, 0), hunk(22, 0, 20, 3)];
    expect(mapOldLine(hunks, 5)).toBe(5);
    expect(mapOldLine(hunks, 15)).toBe(17);
    expect(mapOldLine(hunks, 30)).toBe(29);
  });

  it("puts a line of a changed hunk on the hunk", () => {
    const modified = [hunk(8, 2, 8, 4)];
    expect(mapOldLine(modified, 9)).toBe(9);
    expect(mapOldLine(modified, 11)).toBe(9);
    expect(mapOldLine(modified, 12)).toBe(10);
    const deleted = [hunk(8, 0, 8, 2)];
    expect(mapOldLine(deleted, 9)).toBe(8);
  });
});

describe("placeThreads", () => {
  it("places the threads of the file under their last line, in order", () => {
    const threads = [
      thread(3, "src/a.cs", 40),
      thread(1, "src/a.cs", 10),
      thread(2, "src/b.cs", 5),
      thread(4, "src/a.cs", 10, { system: true }),
      thread(5, "src/a.cs", null),
    ];
    const placed = placeThreads(threads, "src/a.cs", [hunk(0, 1, 0, 0)], 100);
    expect(placed.map((p) => [p.thread.id, p.line])).toEqual([
      [1, 11],
      [3, 41],
    ]);
  });

  it("places a thread on deleted lines where they were when the base text maps onto the pushed one", () => {
    // Its left anchor is old line 3; the push deleted old lines 2-4, so they were at line 2.
    const t = thread(5, "a", null);
    expect(placeThreads([t], "a", [], 50)).toEqual([]);
    // One line added above in the document since the push.
    expect(placeThreads([t], "a", [hunk(0, 1, 0, 0)], 50, [hunk(2, 0, 2, 3)])).toEqual([{ thread: t, line: 3 }]);
  });

  it("keeps a thread past the end of a shortened file on its last line", () => {
    expect(placeThreads([thread(1, "a", 90)], "a", [], 20)[0]!.line).toBe(19);
  });
});

describe("relativeTo", () => {
  it("strips the repository root", () => {
    expect(relativeTo("/r/repo", "/r/repo/src/a.cs")).toBe("src/a.cs");
    expect(relativeTo("/r/repo/", "/r/repo/src/a.cs")).toBe("src/a.cs");
    expect(relativeTo("/r/repo", "/r/other/a.cs")).toBeNull();
    expect(relativeTo(null, "/r/repo/a.cs")).toBeNull();
  });
});
