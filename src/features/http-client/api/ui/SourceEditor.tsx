/** The `.http` text (or a JSON body) beside its form, with the editor's own highlighting, Vim and keys. */
import { useEffect, useRef } from "react";
import { Annotation, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { baseExtensions, compartments } from "@/editor/core/cm/setup";
import { changedPart } from "../files";
import styles from "./Form.module.css";

/** The editor's names for them. */
const MODE = { http: "HTTP", json: "JSON", csharp: "C#" };

/** A change that came from the form: not reported back. */
const fromForm = Annotation.define<boolean>();

export function SourceEditor({
  value,
  onChange,
  language,
  path,
  label,
  onSubmit,
  line,
}: {
  value: string;
  onChange: (text: string) => void;
  language: "http" | "json" | "csharp";
  path: string;
  label: string;
  /** ⌘↩. */
  onSubmit?: () => void;
  /** 0-based line to bring into view when it changes. */
  line?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, onSubmit });
  latest.current = { onChange, onSubmit };
  useEffect(() => {
    let live = true;
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: baseExtensions({
          ctx: { doc: -1, path, language, uiMode: language.toUpperCase(), readOnly: false, virtual: true },
          settings: undefined,
          info: undefined,
          language: null,
          docLength: value.length,
          indent: { tabSize: 2, insertSpaces: true },
          wrapOverride: false,
          contributions: [],
          extra: [
            Prec.highest(
              keymap.of([
                { key: "Mod-Enter", run: () => (latest.current.onSubmit ? (latest.current.onSubmit(), true) : false) },
              ]),
            ),
            Prec.highest(EditorView.contentAttributes.of({ "aria-label": label })),
            EditorView.updateListener.of((u) => {
              if (u.docChanged && !u.transactions.some((t) => t.annotation(fromForm)))
                latest.current.onChange(u.state.doc.toString());
            }),
          ],
        }),
      }),
    });
    view.current = v;
    const description = findLanguageDescription(MODE[language], path);
    if (description)
      void loadSupport(description).then((support) => {
        if (live && support) v.dispatch({ effects: compartments.language.reconfigure(support) });
      });
    return () => {
      live = false;
      view.current = null;
      v.destroy();
    };
    // The text follows through the effect below; only another file makes another editor.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [path, language, label]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const now = v.state.doc.toString();
    if (now === value) return;
    const { from, to, insert } = changedPart(now, value);
    v.dispatch({ changes: { from, to, insert }, annotations: fromForm.of(true) });
  }, [value]);
  useEffect(() => {
    const v = view.current;
    if (!v || line === undefined || v.hasFocus) return;
    const at = v.state.doc.line(Math.min(line + 1, v.state.doc.lines)).from;
    v.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 8 }) });
  }, [line]);
  return <div ref={host} className={styles.source} />;
}
