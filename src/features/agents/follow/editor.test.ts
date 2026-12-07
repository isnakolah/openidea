import { EditorState, RangeSet, type Text } from "@codemirror/state";
import { EditorView, type GutterMarker } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { gutterLaneMarkers, remoteChange } from "@/editor/api";
import { followEditorExtensions } from "./editor";
import { clearTasks, resetFollow, savedMarks, useFollow } from "./followStore";

const PATH = "/w/a.ts";

function stateFor(doc: string) {
  return EditorState.create({
    doc,
    extensions: followEditorExtensions({ doc: 1, path: PATH, language: "typescript", uiMode: null, readOnly: false }),
  });
}

/** 1-based lines with an agent strip. */
function stripLines(state: EditorState): number[] {
  const out: number[] = [];
  for (const set of state.facet(gutterLaneMarkers) as readonly RangeSet<GutterMarker>[])
    set.between(0, state.doc.length, (from) => void out.push(state.doc.lineAt(from).number));
  return out;
}

const decoratedLines = (state: EditorState, doc: Text) => {
  const out = new Set<number>();
  for (const source of state.facet(EditorView.decorations)) {
    const set = typeof source === "function" ? null : source;
    set?.between(0, doc.length, (from) => void out.add(doc.lineAt(from).number));
  }
  return [...out];
};

function writing(task: string | null) {
  useFollow.setState({
    targets: task ? new Map([[PATH, { task, running: true, endedAt: 0 }]]) : new Map(),
    styles: new Map([["t1", { label: "Claude Code", color: "var(--agent-claude)" }]]),
  });
}

describe("agent change marks", () => {
  afterEach(resetFollow);

  it("marks a backend change to a file the agent is editing", () => {
    writing("t1");
    let state = stateFor("a\nb\nc");
    state = state.update({ changes: { from: 3, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
    expect(stripLines(state)).toEqual([3]);
    expect(decoratedLines(state, state.doc)).toContain(3);
    expect(savedMarks(PATH)?.marks).toHaveLength(1);
  });

  it("leaves the user's own typing and unrelated backend changes unmarked", () => {
    writing("t1");
    let state = stateFor("a\nb");
    state = state.update({ changes: { from: 0, insert: "typed\n" }, userEvent: "input" }).state;
    expect(stripLines(state)).toEqual([]);
    writing(null);
    state = state.update({ changes: { from: 0, insert: "remote\n" }, annotations: remoteChange.of(true) }).state;
    expect(stripLines(state)).toEqual([]);
  });

  it("keeps the marks on their lines through later edits", () => {
    writing("t1");
    let state = stateFor("a\nb\nc");
    state = state.update({ changes: { from: 3, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
    state = state.update({ changes: { from: 0, insert: "x\ny\n" }, userEvent: "input" }).state;
    expect(stripLines(state)).toEqual([5]);
    expect(state.doc.line(5).text).toBe("new");
  });

  it("restores the marks when the file is opened again", () => {
    writing("t1");
    let state = stateFor("a\nb");
    state = state.update({ changes: { from: 1, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
    const reopened = stateFor(state.doc.toString());
    expect(stripLines(reopened)).toEqual([2]);
  });

  it("drops the marks of an archived task", () => {
    writing("t1");
    let state = stateFor("a\nb");
    state = state.update({ changes: { from: 1, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
    clearTasks(["t1"]);
    expect(stripLines(stateFor(state.doc.toString()))).toEqual([]);
  });
});
