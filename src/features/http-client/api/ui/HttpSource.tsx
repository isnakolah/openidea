/** The request text of an endpoint, which is in no file yet: the same editor a `.http` file has. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { Annotation, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { findLanguageDescription, loadSupport } from "@/editor/core/cm/languages";
import { baseExtensions, compartments } from "@/editor/core/cm/setup";
import { completionExtension } from "@/editor/lsp/completion";
import { changedPart } from "../files";
import type { StepRun } from "../flowRun";
import { stepAt } from "../httpFile";
import { useRuns } from "../runs";
import { sourceExtension } from "../source";
import { httpCompletion } from "../source/complete";
import { resultsChanged, type SourceHost } from "../source/host";
import { plainHover } from "../source/hover";
import { fileOf } from "../source/model";
import { plainProblems } from "../source/problems";
import styles from "./Form.module.css";

/** A change that came from the page: not reported back. */
const fromPage = Annotation.define<boolean>();

interface Props {
  text: string;
  onChange: (text: string) => void;
  /** Names the document: another id is another one. */
  id: string;
  label: string;
  /** By step. */
  results: readonly (StepRun | null)[];
  /** Its gutter button, and ⌘↩ with the caret in it. */
  onRun: (step: number) => void;
  onStop?: () => void;
  onOpenResult?: (step: number) => void;
  /** The caret is in another request. */
  onStep?: (step: number) => void;
  /** Brought into view when it changes while the keyboard is elsewhere. */
  step?: number;
}

export function HttpSource(props: Props) {
  const { text, id, label, results, step } = props;
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    let live = true;
    const stepOf = (request: number) => fileOf(v.state).steps.findIndex((s) => s.request === request);
    const host: SourceHost = {
      path: null,
      results: () => latest.current.results,
      exchanges: () => useRuns.getState().exchanges,
      onResults: (listener) =>
        useRuns.subscribe((s, p) => {
          if (s.exchanges !== p.exchanges) listener();
        }),
      run: (request) => {
        const at = stepOf(request);
        if (at >= 0) latest.current.onRun(at);
      },
      stop: () => latest.current.onStop?.(),
      sending: () => {
        const at = latest.current.results.findIndex((r) => r?.live);
        const request = at < 0 ? undefined : fileOf(v.state).steps[at]?.request;
        return request === undefined ? null : { request, all: false };
      },
      open: (at) => latest.current.onOpenResult?.(at),
      step: (at) => latest.current.onStep?.(at),
    };
    const runHere = () => {
      const { state } = v;
      const at = Math.max(0, stepAt(fileOf(state), state.selection.main.head));
      if (fileOf(state).steps[at]) latest.current.onRun(at);
      return true;
    };
    const v: EditorView = new EditorView({
      parent: parent.current!,
      state: EditorState.create({
        doc: latest.current.text,
        extensions: baseExtensions({
          ctx: { doc: -1, path: `${id}.http`, language: "http", uiMode: "HTTP", readOnly: false, virtual: true },
          settings: undefined,
          info: undefined,
          language: null,
          docLength: latest.current.text.length,
          indent: { tabSize: 2, insertSpaces: true },
          wrapOverride: false,
          contributions: [
            sourceExtension(host),
            plainProblems,
            plainHover(host),
            EditorState.languageData.of(() => [{ openideaCompletion: httpCompletion(host) }]),
            completionExtension(),
          ],
          extra: [
            Prec.highest(keymap.of([{ key: "Mod-Enter", run: runHere }])),
            Prec.highest(EditorView.contentAttributes.of({ "aria-label": label })),
            EditorView.updateListener.of((u) => {
              if (u.docChanged && !u.transactions.some((t) => t.annotation(fromPage)))
                latest.current.onChange(u.state.doc.toString());
            }),
          ],
        }),
      }),
    });
    view.current = v;
    const description = findLanguageDescription("HTTP", "request.http");
    if (description)
      void loadSupport(description).then((support) => {
        if (live && support) v.dispatch({ effects: compartments.language.reconfigure(support) });
      });
    return () => {
      live = false;
      view.current = null;
      v.destroy();
    };
    // The text follows through the effect below; only another request makes another editor.
  }, [id, label]);
  useEffect(() => {
    const v = view.current;
    const now = v?.state.doc.toString();
    if (!v || now === undefined || now === text) return;
    v.dispatch({ changes: changedPart(now, text), annotations: fromPage.of(true) });
  }, [text]);
  useEffect(() => {
    view.current?.dispatch({ effects: resultsChanged.of(null) });
  }, [results]);
  useEffect(() => {
    const v = view.current;
    if (!v || step === undefined || v.hasFocus) return;
    const at = fileOf(v.state).steps[step];
    if (at) v.dispatch({ effects: EditorView.scrollIntoView(at.span.from, { y: "start", yMargin: 8 }) });
  }, [step, id]);
  return <div ref={parent} className={styles.source} />;
}
