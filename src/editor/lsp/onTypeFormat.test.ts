import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";

const ipc = vi.hoisted(() => ({ lspAutoInsert: vi.fn(), lspOnTypeFormat: vi.fn() }));
vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...ipc } };
});

const { onTypeFormatExtension, typedTrigger } = await import("./onTypeFormat");
const { lspDoc } = await import("./lsp");

/** The transaction that typed `insert` at `at` (a `|` marks the caret in `doc`). */
function typing(doc: string, insert: string, userEvent: string, caretAfter = insert.length): Transaction {
  const at = doc.indexOf("|");
  const state = EditorState.create({ doc: doc.replace("|", ""), selection: { anchor: at } });
  return state.update({ changes: { from: at, insert }, selection: { anchor: at + caretAfter }, userEvent });
}

describe("format as you type", () => {
  it("formats after a typed } or ;", () => {
    expect(typedTrigger(typing("if (x)\n{\n    Go();\n|", "}", "input.type"))).toBe("}");
    expect(typedTrigger(typing("var x = 1|", ";", "input.type"))).toBe(";");
  });

  it("formats after Enter, also between braces", () => {
    expect(typedTrigger(typing("Go();|", "\n    ", "input"))).toBe("\n");
    expect(typedTrigger(typing("if (x) {|}", "\n    \n", "input", 5))).toBe("\n");
  });

  it("formats after a } the editor stepped over", () => {
    const state = EditorState.create({ doc: "{ Go(); }", selection: { anchor: 8 } });
    expect(typedTrigger(state.update({ selection: { anchor: 9 }, userEvent: "input.type" }))).toBe("}");
  });

  it("leaves other typing, pairs the editor inserted and pastes alone", () => {
    expect(typedTrigger(typing("Go(|", ")", "input.type"))).toBeNull();
    // `{` pairs into `{}` with the caret between: the brace before the caret is the typed one.
    expect(typedTrigger(typing("if (x) |", "{}", "input.type", 1))).toBeNull();
    expect(typedTrigger(typing("|", "Go();", "input.paste"))).toBeNull();
    expect(typedTrigger(typing("|", "\n", "input.paste"))).toBeNull();
    expect(typedTrigger(typing("Go|", "();", "input.complete"))).toBeNull();
  });
});

describe("C# layout while typing, through Roslyn", () => {
  const ctx = { doc: 3, path: "/p/A.cs", language: "csharp", uiMode: "C#", readOnly: false };
  const views: EditorView[] = [];
  const editor = (text: string) => {
    const view = new EditorView({
      state: EditorState.create({
        doc: text.replace("|", ""),
        selection: EditorSelection.cursor(text.indexOf("|")),
        extensions: [history(), lspDoc.of(ctx as never), onTypeFormatExtension],
      }),
      parent: document.body,
    });
    views.push(view);
    return view;
  };
  const show = (view: EditorView) => {
    const doc = view.state.doc.toString();
    const head = view.state.selection.main.head;
    return doc.slice(0, head) + "|" + doc.slice(head);
  };
  const settle = () => new Promise((done) => setTimeout(done, 0));
  beforeEach(() => {
    ipc.lspAutoInsert.mockReset();
    ipc.lspOnTypeFormat.mockReset();
    ipc.lspOnTypeFormat.mockResolvedValue({ status: "ok", data: [] });
  });
  afterEach(() => void views.splice(0).forEach((v) => v.destroy()));

  it("puts the braces on lines of their own after Enter, and one undo takes the layout back", async () => {
    // Roslyn's answer for `if (b) {` + Enter, as 5.13 gives it.
    ipc.lspAutoInsert.mockResolvedValue({
      status: "ok",
      data: { range: { start: { line: 0, col: 6 }, end: { line: 2, col: 0 } }, new_text: "\n{\n    $0\n" },
    });
    const view = editor("if (b) {|}");
    view.dispatch({ changes: { from: 8, insert: "\n    \n" }, selection: { anchor: 13 }, userEvent: "input" });
    await settle();
    await settle();
    expect(ipc.lspAutoInsert).toHaveBeenCalledWith(3, { line: 1, col: 4 }, "\n", 4, true);
    expect(show(view)).toBe("if (b)\n{\n    |\n}");
    expect(ipc.lspOnTypeFormat).not.toHaveBeenCalled();
    undo(view);
    expect(view.state.doc.toString()).toBe("if (b) {\n    \n}");
  });

  it("formats the block a typed } closes", async () => {
    ipc.lspOnTypeFormat.mockResolvedValue({
      status: "ok",
      data: [{ range: { start: { line: 0, col: 6 }, end: { line: 0, col: 7 } }, new_text: "\n" }],
    });
    const view = editor("if (b) {\n    Go();\n|");
    view.dispatch(view.state.replaceSelection("}"), { userEvent: "input.type" });
    await settle();
    await settle();
    expect(ipc.lspOnTypeFormat.mock.calls[0]!.slice(1, 3)).toEqual([{ line: 2, col: 1 }, "}"]);
    expect(view.state.doc.toString()).toBe("if (b)\n{\n    Go();\n}");
  });

  it("leaves Enter in a /// comment to the editor", async () => {
    const view = editor("/// <summary>|");
    view.dispatch({ changes: { from: 13, insert: "\n" }, selection: { anchor: 14 }, userEvent: "input" });
    await settle();
    expect(ipc.lspAutoInsert).not.toHaveBeenCalled();
  });
});
