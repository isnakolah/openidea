/**
 * Smart Keys › Reformat code as you type, for C#, as Visual Studio and Rider do it: Enter after
 * `{` puts the braces on lines of their own with the caret between them (Roslyn's
 * `textDocument/_vs_onAutoInsert`), a typed `}` lays out the block it closes and `;` the statement
 * it ends (`textDocument/onTypeFormatting`). The layout is its own undo step, so one undo brings
 * back what was typed as typed. A `}` the editor stepped over (it closed a pair already) counts as
 * typed. Enter in a `///` comment stays with the editor, which continues the comment itself.
 */
import { isolateHistory } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import type { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { commands } from "@/platform/ipc";
import { editorPrefs } from "@/platform/editorSettings";
import { formatOptionsOf } from "./format";
import { docOf, lspRequest } from "./lsp";
import { offsetToPos, rangeToOffsets, textEditsToChanges } from "./positions";

/** The characters Roslyn formats after; Enter is `\n`. */
const TRIGGERS = new Set(["}", ";", "\n"]);

/**
 * What `tr` typed, as `onTypeFormatting`'s `ch`: one of {@link TRIGGERS} that ends right before
 * the caret, or `\n` for a line break plus the new line's indentation. `null` for anything else
 * (a paste, a pair the editor inserted around the caret, several carets).
 */
export function typedTrigger(tr: Transaction): string | null {
  const { state } = tr;
  if (state.selection.ranges.length !== 1 || !state.selection.main.empty) return null;
  const head = state.selection.main.head;
  if (tr.isUserEvent("input.type")) {
    const ch = state.sliceDoc(head - 1, head);
    if (ch !== "}" && ch !== ";") return null;
    if (!tr.docChanged) return ch === "}" && tr.startState.sliceDoc(head - 1, head) === "}" ? ch : null;
    let typed = "";
    tr.changes.iterChanges((_fa, _ta, _fb, toB, text) => {
      if (toB === head) typed = text.toString();
    });
    return typed === ch ? ch : null;
  }
  if (tr.isUserEvent("input") && !tr.isUserEvent("input.paste") && !tr.isUserEvent("input.drop") && tr.docChanged) {
    let enter = false;
    tr.changes.iterChanges((_fa, _ta, fromB, toB, text) => {
      const inserted = text.toString();
      // Enter between `{` and `}` also moves the brace down: the caret ends on the middle line.
      enter = /^(\r?\n[ \t]*)+$/.test(inserted) && fromB <= head && head <= toB;
    });
    return enter ? "\n" : null;
  }
  return null;
}

/** Enter's layout: Roslyn's snippet with `$0` where the caret goes; false when it has none. */
async function layoutAfterEnter(view: EditorView, docId: number): Promise<boolean> {
  const { state } = view;
  const head = state.selection.main.head;
  const above = state.doc.lineAt(head).number > 1 ? state.doc.line(state.doc.lineAt(head).number - 1).text : "";
  if (/^\s*\/\/\//.test(above)) return true;
  const insertSpaces = !state.facet(indentUnit).startsWith("\t");
  const edit = await lspRequest(() =>
    commands.lspAutoInsert(docId, offsetToPos(state.doc, head), "\n", state.tabSize, insertSpaces),
  ).catch(() => null);
  if (!edit) return false;
  if (view.state.doc !== state.doc || view.state.selection.main.head !== head) return true;
  const { from, to } = rangeToOffsets(state.doc, edit.range);
  const snippet = edit.new_text.replace(/\r\n/g, "\n");
  const caret = snippet.indexOf("$0");
  view.dispatch({
    changes: { from, to, insert: snippet.replace("$0", "") },
    selection: caret < 0 ? undefined : { anchor: from + caret },
    annotations: isolateHistory.of("full"),
    userEvent: "format.onType",
    scrollIntoView: true,
  });
  return true;
}

async function formatAfter(view: EditorView, ch: string) {
  const doc = docOf(view);
  if (!doc || doc.readOnly) return;
  const { state } = view;
  const head = state.selection.main.head;
  // After every update listener has run: one of them sends the typed text to the backend, and the
  // request below only waits for edits already on their way.
  await Promise.resolve();
  if (ch === "\n" && (await layoutAfterEnter(view, doc.doc))) return;
  if (view.state.doc !== state.doc) return;
  const edits = await lspRequest(() =>
    commands.lspOnTypeFormat(doc.doc, offsetToPos(state.doc, head), ch, formatOptionsOf(state)),
  ).catch(() => null);
  // Typed on, or moved away, while the server answered.
  if (!edits?.length || view.state.doc !== state.doc || view.state.selection.main.head !== head) return;
  const changes = textEditsToChanges(state.doc, edits);
  if (!changes.length) return;
  view.dispatch({
    changes,
    annotations: isolateHistory.of("full"),
    userEvent: "format.onType",
    scrollIntoView: false,
  });
}

export const onTypeFormatExtension = EditorView.updateListener.of((u) => {
  if (u.state.readOnly || !editorPrefs().smartKeys.formatOnTyping) return;
  const last = u.transactions.at(-1);
  const ch = last ? typedTrigger(last) : null;
  if (ch && TRIGGERS.has(ch)) void formatAfter(u.view, ch);
});
