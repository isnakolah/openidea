import { EditorState, RangeSet, type SelectionRange, type Text } from "@codemirror/state";
import { EditorView, type GutterMarker } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gutterLaneMarkers, remoteChange } from "@/editor/api";
import { followEditorExtensions, markEdit, revealMove } from "./editor";
import { AWAY, FOLLOWING } from "./followState";
import { clearTasks, resetFollow, savedMarks, useFollow } from "./followStore";
import { FRESH_MS } from "./ranges";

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
    styles: new Map([["t1", { label: "Claude Code", color: "var(--agent-claude)", icon: "agent-claude" }]]),
  });
}

/** Classes of the line decorations on 1-based line `n`, and whether the agent's caret is drawn. */
function looks(state: EditorState, n: number) {
  const classes: string[] = [];
  let caret = false;
  const line = state.doc.line(n);
  for (const source of state.facet(EditorView.decorations)) {
    if (typeof source === "function") continue;
    source.between(0, state.doc.length, (from, _to, deco) => {
      const spec = deco.spec as { class?: string; widget?: unknown };
      if (spec.widget) caret = true;
      else if (from === line.from && spec.class) classes.push(spec.class);
    });
  }
  return { classes, caret };
}

/** Any later transaction that maps the marks rebuilds what they look like. */
const touch = (state: EditorState) => state.update({ changes: { from: 0, insert: "x" }, userEvent: "input" }).state;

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

  it("tints lines being written, flashes them once done, then keeps a faint wash", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(10_000);
      writing("t1");
      let state = stateFor("a\nb\nc");
      state = state.update({ changes: { from: 3, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
      expect(looks(state, 3)).toEqual({ classes: ["cm-openidea-agentWriting"], caret: true });

      useFollow.setState({ targets: new Map([[PATH, { task: "t1", running: false, endedAt: 10_000 }]]) });
      state = touch(state);
      expect(looks(state, 3)).toEqual({ classes: ["cm-openidea-agentFlash"], caret: false });

      vi.setSystemTime(10_000 + FRESH_MS);
      state = touch(state);
      expect(looks(state, 3).classes).toEqual(["cm-openidea-agentWash"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the followed agent's caret on its latest change between writes while following", () => {
    writing("t1");
    let state = stateFor("a\nb");
    state = state.update({ changes: { from: 1, insert: "\nnew" }, annotations: remoteChange.of(true) }).state;
    useFollow.setState({ targets: new Map(), task: "t1", caretPath: PATH });
    state = touch(state);
    expect(looks(state, 2).caret).toBe(true);
    useFollow.setState({ caretPath: null });
    state = touch(state);
    expect(looks(state, 2).caret).toBe(false);
  });
});

/** The type of `EditorView.scrollIntoView` effects, to spot them in transactions. */
const SCROLL = (EditorView.scrollIntoView(0) as unknown as { type: unknown }).type;

/** A mounted editor of `doc` and where its transactions scrolled to (range starts). */
function mounted(doc: string) {
  const scrolls: number[] = [];
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        followEditorExtensions({ doc: 1, path: PATH, language: "typescript", uiMode: null, readOnly: false }),
        EditorView.updateListener.of((u) => {
          for (const tr of u.transactions)
            for (const e of tr.effects)
              if ((e as unknown as { type: unknown }).type === SCROLL)
                scrolls.push((e.value as { range: SelectionRange }).range.from);
        }),
      ],
    }),
  });
  return { view, scrolls };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

it("goes quietly when the editor takes another document's state", () => {
  const { view } = mounted("a\nb");
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  view.setState(EditorState.create({ doc: "other" }));
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
  view.destroy();
});

describe("revealing the followed agent's change", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetFollow();
  });

  /** The followed task's edit tool ended at `now`: the file reloads after that. */
  function ended(now: number) {
    useFollow.setState({
      on: true,
      follow: FOLLOWING,
      task: "t1",
      targets: new Map([[PATH, { task: "t1", running: false, endedAt: now }]]),
      styles: new Map([["t1", { label: "Claude Code", color: "var(--agent-claude)", icon: "agent-claude" }]]),
    });
  }

  it("reveals each edit once its text reaches the editor, after the tool ended", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(10_000);
    ended(10_000);
    const { view, scrolls } = mounted("a\nb\nc\nd");
    try {
      markEdit(PATH, "t1", { edits: [{ oldText: "c", newText: "c2" }] });
      await settle();
      // The file hasn't reloaded yet: nothing to show.
      expect(scrolls).toEqual([]);
      vi.setSystemTime(10_100);
      view.dispatch({ changes: { from: 4, to: 5, insert: "c2" }, annotations: remoteChange.of(true) });
      await settle();
      expect(scrolls).toEqual([4]);
      // A later edit in the same file is revealed too.
      vi.setSystemTime(10_200);
      view.dispatch({ changes: { from: 0, to: 1, insert: "a2" }, annotations: remoteChange.of(true) });
      await settle();
      expect(scrolls).toEqual([4, 0]);
    } finally {
      view.destroy();
    }
  });

  it("leaves the view alone once the user took over", async () => {
    ended(Date.now());
    const { view, scrolls } = mounted("a\nb\nc");
    try {
      useFollow.setState({ follow: AWAY });
      view.dispatch({ changes: { from: 2, to: 3, insert: "b2" }, annotations: remoteChange.of(true) });
      await settle();
      expect(scrolls).toEqual([]);
    } finally {
      view.destroy();
    }
  });
});

describe("revealMove", () => {
  const screen = { top: 0, bottom: 400 };

  it("leaves a change well inside the view where it is", () => {
    expect(revealMove({ top: 100, bottom: 160 }, screen, 40)).toBe("none");
  });

  it("scrolls only as far as needed for a change at or near an edge", () => {
    // The last line on screen, cut off at the bottom: counted as visible before, so never moved.
    expect(revealMove({ top: 390, bottom: 410 }, screen, 40)).toBe("nearest");
    expect(revealMove({ top: 10, bottom: 30 }, screen, 40)).toBe("nearest");
  });

  it("centres a change out of view, or too tall to fit beside the margins", () => {
    expect(revealMove({ top: 900, bottom: 920 }, screen, 40)).toBe("center");
    expect(revealMove({ top: 300, bottom: 700 }, screen, 40)).toBe("center");
  });
});
