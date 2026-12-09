import { beforeEach, describe, expect, it } from "vitest";
import { agentChangedLines, changedLineOffsets } from "./selfReview";
import { clearNotes, notesOf, notesPrompt, setNote } from "./selfReviewNotes";

describe("lines the agent changed after the pre-review", () => {
  it("are the lines an edit wrote, less those it kept", () => {
    expect(changedLineOffsets("a\nb\nc", "a\nB\nc\nd")).toEqual([1, 3]);
    expect(changedLineOffsets(null, "x\ny")).toEqual([0, 1]);
  });

  it("are found where the edit's text is in the file now", () => {
    const text = "class A {\n  int x;\n  int y = 2;\n}\n";
    const lines = agentChangedLines(text, [
      { path: "/r/A.cs", oldText: "  int x;\n  int y;", newText: "  int x;\n  int y = 2;" },
      { path: "/r/A.cs", oldText: "gone", newText: "not in the file any more" },
    ]);
    expect([...lines]).toEqual([2]);
  });
});

describe("notes for yourself", () => {
  beforeEach(() => clearNotes("t1"));

  it("are kept per session, one per line, and read as path:line — note", () => {
    setNote("t1", "/repo/src/b.cs", 9, "check the null case");
    setNote("t1", "/repo/src/a.cs", 0, "first\nline");
    setNote("t1", "/repo/src/b.cs", 9, "check the null round");
    expect(notesOf("t1")).toHaveLength(2);
    expect(notesPrompt(notesOf("t1"), "/repo")).toBe("src/a.cs:1 — first line\nsrc/b.cs:10 — check the null round");
    setNote("t1", "/repo/src/a.cs", 0, " ");
    expect(notesOf("t1")).toHaveLength(1);
    expect(notesOf("other")).toHaveLength(0);
  });
});
