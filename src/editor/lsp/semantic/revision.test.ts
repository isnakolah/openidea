import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { RevisionDocument } from "@/editor/api";

const tokensOf = (data: number[]) => ({ data, tokenTypes: ["class", "method"], tokenModifiers: [] });
const lspSemanticTokens = vi.fn(async (_doc: number) => ({
  status: "ok" as const,
  // `Foo` (line 0) is a type, `run` (line 2) a method.
  data: tokensOf([0, 0, 3, 0, 0, 2, 4, 3, 1, 0]),
}));

vi.mock("@/platform/ipc", async (orig) => {
  const actual = await orig<typeof import("@/platform/ipc")>();
  return { ...actual, isTauri: () => true, commands: { ...actual.commands, lspSemanticTokens } };
});

const { lineMapping, mapSemanticTokens, revisionSemanticExtension, forgetRevisionTokens } = await import("./revision");
const { semanticHighlights } = await import("./index");

const WORKING = "Foo x;\nint y;\n    run();\n";

const views: EditorView[] = [];
afterEach(() => {
  views.splice(0).forEach((v) => v.destroy());
  forgetRevisionTokens();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("lineMapping", () => {
  it("pairs the lines a line diff leaves unchanged", () => {
    expect([...lineMapping(["a", "b", "c", "d"], ["a", "x", "c", "d", "e"])]).toEqual([0, -1, 2, 3, -1]);
  });

  it("follows lines moved by insertions and deletions above them", () => {
    expect([...lineMapping(["a", "b", "c"], ["n", "n", "a", "c"])]).toEqual([-1, -1, 0, 2]);
  });

  it("maps nothing between unrelated texts", () => {
    expect([...lineMapping(["a"], ["b", "c"])]).toEqual([-1, -1]);
  });
});

describe("mapSemanticTokens", () => {
  it("returns the tokens as they are for equal texts", () => {
    const tokens = tokensOf([0, 0, 3, 0, 0]);
    expect(mapSemanticTokens(tokens, WORKING, WORKING)).toBe(tokens);
  });

  it("moves the tokens of unchanged lines and drops those of changed ones", () => {
    const tokens = tokensOf([0, 0, 3, 0, 0, 1, 0, 3, 0, 0, 2, 4, 3, 1, 0]);
    // A line added above, `int y;` changed: `Foo` and `run` move down one line, `int` goes.
    const revision = "// header\nFoo x;\nlong y;\n    run();\n";
    expect(mapSemanticTokens(tokens, WORKING, revision).data).toEqual([1, 0, 3, 0, 0, 3, 4, 3, 1, 0]);
  });

  it("treats CRLF line breaks as line breaks", () => {
    const tokens = tokensOf([1, 0, 3, 0, 0]);
    expect(mapSemanticTokens(tokens, "a\r\nFoo\r\n", "b\nFoo\n").data).toEqual([1, 0, 3, 0, 0]);
  });
});

function working(text = WORKING, release = vi.fn()): RevisionDocument & { release: () => void } {
  return {
    context: () => ({ doc: 7, path: "/p/A.cs", language: "csharp", uiMode: null, readOnly: false }),
    text: () => text,
    synced: () => Promise.resolve(),
    subscribeExternalChanges: () => () => {},
    release,
  };
}

function pane(doc: string, open: () => Promise<RevisionDocument | null>) {
  const view = new EditorView({ state: EditorState.create({ doc, extensions: [revisionSemanticExtension(open)] }) });
  document.body.append(view.dom);
  views.push(view);
  return view;
}

/** The marked texts in the state: CodeMirror draws nothing while its own (stubbed) observer reports it hidden. */
const markedInState = (view: EditorView, cls: string) => {
  const out: string[] = [];
  semanticHighlights(view.state).between(0, view.state.doc.length, (from, to, d) => {
    if (String(d.spec.class).split(" ").includes(cls)) out.push(view.state.sliceDoc(from, to));
  });
  return out;
};

const marked = (view: EditorView, cls: string) =>
  [...view.contentDOM.querySelectorAll(`.${cls}`)].map((e) => e.textContent);

describe("revisionSemanticExtension", () => {
  it("colours the lines a revision shares with the working copy from its tokens", async () => {
    const view = pane("// header\nFoo x;\nlong y;\n    run();\n", () => Promise.resolve(working()));
    await vi.waitFor(() => expect(marked(view, "cm-sem-type")).toEqual(["Foo"]));
    expect(marked(view, "cm-sem-function")).toEqual(["run"]);
    expect(lspSemanticTokens).toHaveBeenCalledWith(7);
  });

  it("asks once for the working copy's text, for both sides of a diff", async () => {
    const left = pane(WORKING, () => Promise.resolve(working()));
    const right = pane("Foo x;\n", () => Promise.resolve(working()));
    await vi.waitFor(() => expect(marked(left, "cm-sem-type")).toEqual(["Foo"]));
    await vi.waitFor(() => expect(marked(right, "cm-sem-type")).toEqual(["Foo"]));
    expect(lspSemanticTokens).toHaveBeenCalledTimes(1);
  });

  it("releases the document it joined when the pane closes", async () => {
    const release = vi.fn();
    const view = pane(WORKING, () => Promise.resolve(working(WORKING, release)));
    await vi.waitFor(() => expect(marked(view, "cm-sem-type")).toEqual(["Foo"]));
    view.destroy();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("joins no document and asks nothing while the pane is off screen", async () => {
    const observers: Array<{ cb: IntersectionObserverCallback; targets: Element[] }> = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        private entry: { cb: IntersectionObserverCallback; targets: Element[] };
        constructor(cb: IntersectionObserverCallback) {
          observers.push((this.entry = { cb, targets: [] }));
        }
        observe(el: Element) {
          this.entry.targets.push(el);
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      },
    );
    try {
      const open = vi.fn(() => Promise.resolve(working()));
      const view = pane(WORKING, open);
      await new Promise((r) => setTimeout(r, 20));
      expect(open).not.toHaveBeenCalled();
      for (const o of observers.filter((o) => o.targets.includes(view.dom)))
        o.cb(
          [{ isIntersecting: true, target: view.dom } as unknown as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      await vi.waitFor(() => expect(markedInState(view, "cm-sem-type")).toEqual(["Foo"]));
      expect(open).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves the syntax colours alone without a working copy", async () => {
    const view = pane(WORKING, () => Promise.resolve(null));
    await new Promise((r) => setTimeout(r, 20));
    expect(lspSemanticTokens).not.toHaveBeenCalled();
    expect(marked(view, "cm-sem-type")).toEqual([]);
  });
});
