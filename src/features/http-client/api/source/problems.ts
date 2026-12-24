/** What doesn't read as a request, marked in the text. */
import type { Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { offsetsToRange, problemProviders } from "@/editor/api";
import { setFileDiagnostics } from "@/editor/lsp/diagnostics";
import type { Diagnostic } from "@/platform/ipc";
import type { HttpFile } from "../httpFile";
import { fileOf, httpModel } from "./model";
import styles from "./Source.module.css";

export const HTTP_FILE_PRODUCER = "http-file";
/** Not at every key: half a word is no mistake yet. */
const PAUSE = 500;

const watching = new Map<string, number>();

/** In a file they are the IDE's own problems: underlined, on hover, in the Problems window and with F2. */
export const fileProblems = (path: string): Extension =>
  ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | undefined;
      constructor(readonly view: EditorView) {
        watching.set(path, (watching.get(path) ?? 0) + 1);
        this.later(0);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.later(PAUSE);
      }
      later(wait: number) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          const { state } = this.view;
          setFileDiagnostics(
            path,
            HTTP_FILE_PRODUCER,
            fileOf(state).problems.map(
              (p): Diagnostic => ({
                range: offsetsToRange(state.doc, p.span.from, Math.max(p.span.to, p.span.from)),
                severity: p.blocks ? "error" : "warning",
                message: p.message,
                source: "HTTP Client",
                code: null,
              }),
            ),
          );
        }, wait);
      }
      destroy() {
        clearTimeout(this.timer);
        const left = (watching.get(path) ?? 1) - 1;
        if (left > 0) watching.set(path, left);
        else {
          watching.delete(path);
          setFileDiagnostics(path, HTTP_FILE_PRODUCER, []);
        }
      }
    },
  );

const marks = (file: HttpFile, length: number): DecorationSet =>
  Decoration.set(
    file.problems.flatMap((p) =>
      p.span.to > p.span.from && p.span.to <= length
        ? [
            Decoration.mark({
              class: styles.problem,
              attributes: { title: p.message, ...(p.blocks ? { "data-blocks": "" } : {}) },
            }).range(p.span.from, p.span.to),
          ]
        : [],
    ),
    true,
  );

/** The same for text that is in no file. */
export const plainProblems: Extension = [
  EditorView.decorations.compute([httpModel], (state) => {
    const { file, current } = state.field(httpModel);
    return current ? marks(file, state.doc.length) : Decoration.none;
  }),
  problemProviders.of((state) =>
    fileOf(state).problems.map((p) => ({
      from: p.span.from,
      to: p.span.to,
      severity: p.blocks ? "error" : "warning",
      message: p.message,
    })),
  ),
];
