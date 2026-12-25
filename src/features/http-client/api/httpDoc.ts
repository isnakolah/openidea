/** The open text of a `.http` file, for whatever stands beside its editor: read, watched and changed there. */
import { redo, undo } from "@codemirror/commands";
import { Transaction, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { create } from "zustand";
import type { Edits } from "./httpEdit";
import type { HttpFile } from "./httpFile";
import { fileOf, httpModel, readNow } from "./source/model";

export interface HttpDoc {
  path: string;
  text: string;
  file: HttpFile;
}

const useHttpDocs = create<{ byPath: Readonly<Record<string, HttpDoc>> }>(() => ({ byPath: {} }));

/** Every view of a path: a split shows it twice. */
const views = new Map<string, Set<EditorView>>();
const viewOf = (path: string): EditorView | null => {
  const all = [...(views.get(path) ?? [])];
  return all.find((v) => v.hasFocus) ?? all[0] ?? null;
};

function publish(path: string, file: HttpFile): void {
  if (useHttpDocs.getState().byPath[path]?.file === file) return;
  useHttpDocs.setState((s) => ({ byPath: { ...s.byPath, [path]: { path, text: file.text, file } } }));
}

/** Makes the text of `path` known while an editor shows it. Needs `httpModelExtension`. */
export const publishHttp = (path: string): Extension =>
  ViewPlugin.fromClass(
    class {
      constructor(readonly view: EditorView) {
        views.set(path, (views.get(path) ?? new Set()).add(view));
        publish(path, fileOf(view.state));
      }
      update(u: ViewUpdate) {
        const { file, current } = u.state.field(httpModel);
        if (current) publish(path, file);
      }
      destroy() {
        const open = views.get(path);
        open?.delete(this.view);
        if (open?.size) return;
        views.delete(path);
        // Extensions that load later rebuild the plugins of a view that stays.
        queueMicrotask(() => {
          if (views.has(path)) return;
          useHttpDocs.setState((s) => {
            const { [path]: _, ...byPath } = s.byPath;
            return { byPath };
          });
        });
      }
    },
  );

/** Null until the text editor has loaded. */
export const useHttpDoc = (path: string): HttpDoc | null => useHttpDocs((s) => s.byPath[path] ?? null);

/** The same outside React, always read from the text as it is now. */
export function httpDoc(path: string): HttpDoc | null {
  const view = viewOf(path);
  if (!view) return useHttpDocs.getState().byPath[path] ?? null;
  const file = fileOf(view.state);
  return { path, text: file.text, file };
}

/**
 * Writes `edits`, made from `httpDoc(path)`, as one step of undo; keys typed in a field one after
 * the other are one step too, as in the text. False when they can't be written.
 */
export function editHttp(path: string, edits: Edits): boolean {
  const view = viewOf(path);
  if (!edits || !view || view.state.readOnly) return false;
  if (!edits.length) return true;
  if (edits.some((e) => e.from > e.to || e.to > view.state.doc.length)) return false;
  const [only] = edits;
  const typed = edits.length === 1 && only!.insert.length <= 1 && only!.to - only!.from <= 1;
  view.dispatch({
    changes: edits,
    annotations: [
      Transaction.userEvent.of(!typed ? "input.form" : only!.insert ? "input.type" : "delete.backward"),
      readNow.of(true),
    ],
  });
  return true;
}

export const undoHttp = (path: string): boolean => {
  const view = viewOf(path);
  return !!view && undo(view);
};
export const redoHttp = (path: string): boolean => {
  const view = viewOf(path);
  return !!view && redo(view);
};

/** Puts the caret on a step's request line and brings it into view. */
export function revealStep(path: string, step: number): void {
  const view = viewOf(path);
  const at = view && fileOf(view.state).steps[step];
  if (!at) return;
  view.dispatch({
    selection: { anchor: at.requestSpan.from },
    effects: EditorView.scrollIntoView(at.requestSpan.from, { y: "center" }),
  });
  view.focus();
}
