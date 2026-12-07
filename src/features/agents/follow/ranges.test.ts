import { ChangeSet, EditorState, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  FRESH_MS,
  addSpans,
  changedSpans,
  latestMark,
  mapMarks,
  markSeen,
  marksAt,
  phaseOf,
  pruneUnchanged,
  restoreMarks,
  spansFromBase,
  spansOfEdits,
  editLine,
  uncoveredSpans,
  type AgentMark,
} from "./ranges";

const doc = (...lines: string[]) => Text.of(lines);

/** Applies `spec` to `text`, returning the changes and the new document. */
function edit(text: Text, spec: { from: number; to?: number; insert?: string }) {
  const changes = ChangeSet.of(spec, text.length);
  return { changes, doc: changes.apply(text) };
}

/** 1-based line numbers a mark covers. */
const lines = (d: Text, m: { from: number; to: number }) => [d.lineAt(m.from).number, d.lineAt(m.to).number];

describe("changedSpans", () => {
  it("covers the lines an insertion added, not the line it was appended to", () => {
    const before = doc("a", "b", "c");
    const { changes, doc: after } = edit(before, { from: before.line(1).to, insert: "\nx\ny" });
    const [span] = changedSpans(changes, after);
    expect(lines(after, span!)).toEqual([2, 3]);
    expect(span!.deleted).toBe(false);
    expect(span!.caret).toBe(after.line(3).to);
  });

  it("covers a line inserted at a line start, not the line pushed down", () => {
    const before = doc("a", "b");
    const { changes, doc: after } = edit(before, { from: before.line(2).from, insert: "new\n" });
    expect(changedSpans(changes, after).map((s) => lines(after, s))).toEqual([[2, 2]]);
  });

  it("covers a rewritten line", () => {
    const before = doc("a", "hello", "c");
    const { changes, doc: after } = edit(before, {
      from: before.line(2).from + 1,
      to: before.line(2).to,
      insert: "ola",
    });
    expect(changedSpans(changes, after).map((s) => lines(after, s))).toEqual([[2, 2]]);
  });

  it("reports a pure deletion as a notch on the line after it", () => {
    const before = doc("a", "gone", "c");
    const { changes, doc: after } = edit(before, { from: before.line(2).from, to: before.line(3).from });
    const [span] = changedSpans(changes, after);
    expect(span).toMatchObject({ deleted: true, from: after.line(2).from, to: after.line(2).from });
  });
});

describe("addSpans", () => {
  const before = doc("a", "b", "c", "d", "e");

  it("merges adjacent writes of one task into one mark", () => {
    let marks = addSpans([], [{ from: before.line(2).from, to: before.line(2).to, deleted: false, caret: 3 }], "t", 1);
    marks = addSpans(marks, [{ from: before.line(3).from, to: before.line(3).to, deleted: false, caret: 5 }], "t", 2);
    expect(marks).toHaveLength(1);
    expect(lines(before, marks[0]!)).toEqual([2, 3]);
    expect(marks[0]!.writtenAt).toBe(2);
  });

  it("keeps the marks of different tasks apart", () => {
    let marks = addSpans([], [{ from: before.line(2).from, to: before.line(2).to, deleted: false, caret: 3 }], "a", 1);
    marks = addSpans(marks, [{ from: before.line(3).from, to: before.line(3).to, deleted: false, caret: 5 }], "b", 2);
    expect(marks.map((m) => m.task)).toEqual(["a", "b"]);
  });

  it("makes a seen mark unseen again when the agent writes into it", () => {
    let marks = addSpans([], [{ from: 0, to: 1, deleted: false, caret: 1 }], "t", 1);
    marks = markSeen(marks, new Set([marks[0]!.id]));
    marks = addSpans(marks, [{ from: 0, to: 1, deleted: false, caret: 1 }], "t", 5);
    expect(marks[0]!.seen).toBe(false);
  });

  it("absorbs a deletion inside a mark of the same task", () => {
    let marks = addSpans([], [{ from: before.line(2).from, to: before.line(4).to, deleted: false, caret: 7 }], "t", 1);
    marks = addSpans(marks, [{ from: before.line(3).from, to: before.line(3).from, deleted: true, caret: 4 }], "t", 2);
    expect(marks).toHaveLength(1);
    expect(marks[0]!.deleted).toBe(false);
  });
});

describe("mapMarks", () => {
  const base = doc("one", "two", "three", "four");
  const mark = (from: number, to: number): AgentMark => ({
    id: 1,
    task: "t",
    from,
    to,
    deleted: false,
    caret: to,
    writtenAt: 0,
    seen: false,
  });

  it("follows its lines when text is inserted above", () => {
    const m = mark(base.line(3).from, base.line(3).to);
    const { changes, doc: after } = edit(base, { from: 0, insert: "zero\n" });
    const [mapped] = mapMarks([m], changes, after);
    expect(after.sliceString(mapped!.from, mapped!.to)).toBe("three");
  });

  it("grows with typing inside it and keeps whole lines", () => {
    const m = mark(base.line(2).from, base.line(3).to);
    const { changes, doc: after } = edit(base, { from: base.line(2).from + 1, insert: "XX" });
    const [mapped] = mapMarks([m], changes, after);
    expect(after.sliceString(mapped!.from, mapped!.to)).toBe("tXXwo\nthree");
  });

  it("drops a mark whose lines were deleted", () => {
    const m = mark(base.line(2).from, base.line(2).to);
    const { changes, doc: after } = edit(base, { from: base.line(2).from, to: base.line(3).from });
    expect(mapMarks([m], changes, after)).toEqual([]);
  });

  it("maps through a real editor transaction", () => {
    const state = EditorState.create({ doc: "a\nb\nc" });
    const m = mark(state.doc.line(2).from, state.doc.line(2).to);
    const tr = state.update({ changes: { from: 0, insert: "x\ny\n" } });
    const [mapped] = mapMarks([m], tr.changes, tr.state.doc);
    expect(tr.state.doc.lineAt(mapped!.from).number).toBe(4);
  });
});

describe("phases", () => {
  const m: AgentMark = { id: 1, task: "t", from: 0, to: 1, deleted: false, caret: 1, writtenAt: 1_000, seen: false };

  it("is fresh while written and shortly after, then unseen, then seen", () => {
    expect(phaseOf(m, 1_000 + FRESH_MS + 1, true)).toBe("fresh");
    expect(phaseOf(m, 1_000 + FRESH_MS - 1, false)).toBe("fresh");
    expect(phaseOf(m, 1_000 + FRESH_MS, false)).toBe("unseen");
    expect(phaseOf({ ...m, seen: true }, 1_000, true)).toBe("seen");
  });

  it("finds the unseen marks the caret is in", () => {
    const marks = [m, { ...m, id: 2, from: 5, to: 9 }];
    expect(marksAt(marks, 7)).toEqual([2]);
    expect(marksAt(markSeen(marks, new Set([2])), 7)).toEqual([]);
  });

  it("drops old marks VCS no longer reports, keeps recent ones and overlapping ones", () => {
    const old = { ...m, id: 1, from: 0, to: 4, writtenAt: 0 };
    const kept = { ...m, id: 2, from: 10, to: 14, writtenAt: 0 };
    const recent = { ...m, id: 3, from: 20, to: 24, writtenAt: 9_500 };
    expect(pruneUnchanged([old, kept, recent], [{ from: 12, to: 13 }], 10_000).map((x) => x.id)).toEqual([2, 3]);
  });

  it("picks the latest write of a task", () => {
    const marks = [m, { ...m, id: 2, writtenAt: 5_000 }, { ...m, id: 3, task: "other", writtenAt: 9_000 }];
    expect(latestMark(marks, "t")?.id).toBe(2);
    expect(latestMark(marks, "none")).toBeNull();
  });
});

describe("restoreMarks", () => {
  it("restores exactly on the same text and by line number otherwise", () => {
    const old = doc("a", "bb", "cc", "d");
    const m: AgentMark = {
      id: 1,
      task: "t",
      from: old.line(2).from,
      to: old.line(3).to,
      deleted: false,
      caret: old.line(3).to,
      writtenAt: 0,
      seen: false,
    };
    expect(restoreMarks([m], old, doc("a", "bb", "cc", "d"))).toEqual([m]);
    const changed = doc("a long first line", "bb", "cc", "d");
    const [moved] = restoreMarks([m], old, changed);
    expect(changed.sliceString(moved!.from, moved!.to)).toBe("bb\ncc");
    expect(restoreMarks([m], old, doc("a"))).toEqual([]);
  });
});

describe("marks from the turn's base text", () => {
  const lines = (d: Text, spans: { from: number; to: number; deleted: boolean }[]) =>
    spans.map((s) => [d.lineAt(s.from).number, d.lineAt(s.to).number, s.deleted]);

  it("finds the lines that differ from the base, however the file reached the editor", () => {
    const now = doc("a", "B changed", "c", "new line", "e");
    expect(lines(now, spansFromBase("a\nb\nc\ne", now))).toEqual([
      [2, 2, false],
      [4, 4, false],
    ]);
    expect(spansFromBase("a\nb", doc("a", "b"))).toEqual([]);
    const removed = doc("a", "c");
    expect(lines(removed, spansFromBase("a\nb\nc", removed))).toEqual([[2, 2, true]]);
  });

  it("marks a file the turn created whole", () => {
    const created = doc("one", "two");
    expect(lines(created, spansFromBase("", created))).toEqual([[1, 2, false]]);
  });

  it("leaves out what the task's marks already cover, so seen lines don't flash again", () => {
    const d = doc("a", "b", "c", "d");
    const marks = addSpans([], [{ from: d.line(2).from, to: d.line(3).to, deleted: false, caret: 0 }], "t", 0);
    const spans = [
      { from: d.line(2).from, to: d.line(2).to, deleted: false, caret: 0 },
      { from: d.line(4).from, to: d.line(4).to, deleted: false, caret: 0 },
    ];
    expect(uncoveredSpans(marks, spans, "t")).toEqual([spans[1]]);
    expect(uncoveredSpans(marks, spans, "other")).toEqual(spans);
  });
});

describe("marks of one edit", () => {
  const lines = (d: Text, spans: { from: number; to: number; deleted: boolean }[] | null) =>
    spans?.map((s) => [d.lineAt(s.from).number, d.lineAt(s.to).number, s.deleted]) ?? null;

  it("marks only what the edit wrote, not the turn's other changes", () => {
    // Line 1 changed earlier in the turn; the edit wrote lines 3-4.
    const d = doc("EARLIER", "b", "new c", "extra", "e");
    expect(lines(d, spansOfEdits([{ oldText: "c", newText: "new c\nextra" }], d))).toEqual([[3, 4, false]]);
  });

  it("waits while the editor doesn't hold the edit yet", () => {
    expect(spansOfEdits([{ oldText: "a", newText: "zzz" }], doc("a", "b"))).toBeNull();
  });

  it("takes the occurrence nearest where the agent wrote", () => {
    const d = doc("x = 1", "y", "x = 1");
    const near = d.line(3).from;
    expect(lines(d, spansOfEdits([{ oldText: "x = 0", newText: "x = 1" }], d, near))).toEqual([[3, 3, false]]);
  });
});

describe("the line a diff opens at", () => {
  it("is where the last edit starts to differ, past the context it repeats", () => {
    const text = "a\nb\nkeep\nchanged\nz";
    expect(editLine(text, [{ oldText: "keep\nold", newText: "keep\nchanged" }])).toBe(3);
    expect(editLine(text, [{ oldText: "", newText: "missing" }])).toBeNull();
    expect(editLine(text, [])).toBeNull();
  });
});
