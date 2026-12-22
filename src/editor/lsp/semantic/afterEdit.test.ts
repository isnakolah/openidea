import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { EditorDocContext } from "@/editor/api";

// Every line `fieldN` is a `property`; the answers cover the lines asked for.
const tokensFor = (text: string, fromLine = 0, toLine = Infinity) => {
  const data: number[] = [];
  text.split("\n").forEach((line, l) => {
    if (l >= fromLine && l <= toLine && line.startsWith("field")) data.push(l, 0, line.length, 0, 0);
  });
  return { data, tokenTypes: ["property"], tokenModifiers: [] };
};

const calls = vi.hoisted(() => [] as string[]);
/** The server answers ranges only (Roslyn), or can't send this whole file. */
let byRange = false;
const lspSemanticTokens = vi.fn(async (_doc: number) => {
  calls.push("whole");
  const tokens = byRange ? { ...tokensFor(""), byRange } : tokensFor(currentText());
  return { status: "ok" as const, data: tokens };
});
const lspSemanticTokensRange = vi.fn(
  async (_request: number, _doc: number, range: { start: { line: number }; end: { line: number } }) => {
    calls.push("range");
    return { status: "ok" as const, data: tokensFor(currentText(), range.start.line, range.end.line) };
  },
);
let currentText = () => "";

vi.mock("@/platform/ipc", async (orig) => {
  const actual = await orig<typeof import("@/platform/ipc")>();
  return {
    ...actual,
    isTauri: () => true,
    commands: { ...actual.commands, lspSemanticTokens, lspSemanticTokensRange },
  };
});
vi.mock("../availability", () => ({
  featureBackoff: () => ({ active: () => false, mark: () => {} }),
  onLspRefresh: () => () => {},
  onServerSettled: () => () => {},
}));

const { semanticExtension } = await import("./index");
const { lspDoc } = await import("../lsp");
const { viewShown } = await import("@/editor/api");

afterEach(() => {
  calls.length = 0;
  byRange = false;
  vi.clearAllMocks();
  vi.useRealTimers();
});

const source = (lines: number) => Array.from({ length: lines }, (_, i) => `field${i}`).join("\n");

function open(lines: number, attached = true) {
  const view = new EditorView({
    parent: attached ? document.body : undefined,
    state: EditorState.create({
      doc: source(lines),
      extensions: [lspDoc.of({ doc: 7, language: "java" } as EditorDocContext), semanticExtension()],
    }),
  });
  currentText = () => view.state.doc.toString();
  return view;
}

describe("server colours after an edit", () => {
  it("asks for the lines on screen first in a long file, then the whole file once typing pauses", async () => {
    vi.useFakeTimers();
    const view = open(300);
    await vi.advanceTimersByTimeAsync(1000);
    calls.length = 0;
    view.dispatch({ changes: { from: 0, insert: "field_new\n" } });
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toEqual(["range"]);
    expect(view.contentDOM.querySelector(".cm-sem-property")?.textContent).toBe("field_new");
    await vi.advanceTimersByTimeAsync(1500);
    expect(calls).toEqual(["range", "whole"]);
    view.destroy();
  });

  it("keeps to ranges when the server answers nothing else", async () => {
    vi.useFakeTimers();
    byRange = true;
    const view = open(300);
    await vi.advanceTimersByTimeAsync(1000);
    // Opening asks once more when the view settles, as for every server.
    expect(calls.slice(0, 2)).toEqual(["whole", "range"]);
    calls.length = 0;
    view.dispatch({ changes: { from: 0, insert: "field_new\n" } });
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toEqual(["range"]);
    expect(view.contentDOM.querySelector(".cm-sem-property")?.textContent).toBe("field_new");
    await vi.advanceTimersByTimeAsync(1500);
    expect(calls).toEqual(["range", "whole", "range"]);
    expect(view.contentDOM.querySelector(".cm-sem-property")?.textContent).toBe("field_new");
    view.destroy();
  });

  it("asks for the whole file alone in a short one", async () => {
    vi.useFakeTimers();
    const view = open(40);
    await vi.advanceTimersByTimeAsync(1000);
    calls.length = 0;
    view.dispatch({ changes: { from: 0, insert: "field_new\n" } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toEqual(["whole"]);
    view.destroy();
  });

  it("asks once it is attached, when it opened detached", async () => {
    vi.useFakeTimers();
    const view = open(40, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    document.body.append(view.dom);
    view.dispatch({ effects: viewShown.of(null) });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual(["whole"]);
    expect(view.contentDOM.querySelector(".cm-sem-property")).not.toBeNull();
    view.destroy();
  });
});
