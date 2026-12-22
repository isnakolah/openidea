/**
 * The file of a step, read-only and as an editor shows it, with what the step changed lit. It opens
 * at the change, and follows the next one of the step until the reader scrolls or clicks in it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { codePreviewExtensions } from "@/editor/api";
import type { CodePage } from "./code";
import { revealLines, showStepMarks, stepMarks, type Writer } from "./lines";
import styles from "./Live.module.css";

interface LiveCodeProps {
  /** The step's id: another one opens at its own change. */
  step: string;
  page: CodePage;
  writer: Writer | null;
}

export function LiveCode({ step, page, writer }: LiveCodeProps) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<EditorView | null>(null);
  /** The step and the change last brought into view; `own`: the reader has gone their own way since. */
  const read = useRef<{ step: string; last: string; own: boolean }>({ step: "", last: "", own: false });
  const { path } = page;
  const part = page.state === "part";

  useEffect(() => {
    let live = true;
    let made: EditorView | null = null;
    void codePreviewExtensions(path)
      .catch(() => [])
      .then((extensions) => {
        if (!live || !host.current) return;
        made = new EditorView({
          parent: host.current,
          state: EditorState.create({ extensions: [stepMarks, extensions, EditorState.readOnly.of(true)] }),
        });
        read.current = { step: "", last: "", own: false };
        setView(made);
      });
    return () => {
      live = false;
      made?.destroy();
      setView(null);
    };
  }, [path]);

  const { line, name, color } = writer ?? { line: null, name: "", color: "" };
  useLayoutEffect(() => {
    if (!view) return;
    showStepMarks(view, { page, writer: line === null ? null : { line, name, color } });
    if (!page.last) return;
    const now = `${page.state}:${page.last.from}:${page.last.to}`;
    const { current: was } = read;
    const another = was.step !== step;
    if (!another && (was.own || was.last === now)) return;
    read.current = { step, last: now, own: false };
    revealLines(view, page.last);
  }, [view, page, step, line, name, color]);

  const goOwnWay = () => void (read.current.own = true);
  return (
    <div
      ref={host}
      className={styles.code}
      data-part={part || undefined}
      onWheelCapture={goOwnWay}
      onPointerDownCapture={goOwnWay}
      onKeyDownCapture={goOwnWay}
    />
  );
}
