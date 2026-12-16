/** A flow's text while someone edits it: written a moment after the last change, with undo. */
import { useCallback, useEffect, useRef, useState, useLayoutEffect } from "react";
import { failed } from "./create";
import { writeText } from "./files";
import { reloadFile, useApi } from "./project";

const WRITE_AFTER = 350;
const MAX_UNDO = 100;

export interface FlowText {
  text: string | null;
  change: (text: string) => void;
  undo: () => void;
  redo: () => void;
  /** Writes what is waiting now: a run reads the file as it is shown. */
  flush: () => Promise<void>;
}

export function useFlowText(path: string): FlowText {
  const file = useApi((s) => s.flows.find((f) => f.path === path) ?? s.files.find((f) => f.path === path));
  const saved = file?.text ?? null;
  const [own, setOwn] = useState<string | null>(null);
  const state = useRef({
    own: null as string | null,
    shown: saved,
    undo: [] as string[],
    redo: [] as string[],
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  const shown = own ?? saved;
  useLayoutEffect(() => {
    state.current.shown = shown;
  }, [shown]);

  const flush = useCallback(async () => {
    const s = state.current;
    clearTimeout(s.timer);
    const text = s.own;
    if (text === null) return;
    await writeText(path, text);
    await reloadFile(path);
    // Typed on while it was written: that is the next write's.
    if (s.own === text) {
      s.own = null;
      setOwn(null);
    }
  }, [path]);

  const put = useCallback(
    (text: string) => {
      const s = state.current;
      s.own = text;
      s.shown = text;
      setOwn(text);
      clearTimeout(s.timer);
      s.timer = setTimeout(() => void flush().catch(failed("Cannot save the flow")), WRITE_AFTER);
    },
    [flush],
  );

  const change = useCallback(
    (text: string) => {
      const s = state.current;
      if (text === s.shown) return;
      if (s.shown !== null) s.undo = [...s.undo.slice(-MAX_UNDO), s.shown];
      s.redo = [];
      put(text);
    },
    [put],
  );
  const step = useCallback(
    (from: "undo" | "redo", to: "undo" | "redo") => {
      const s = state.current;
      const text = s[from].pop();
      if (text === undefined || s.shown === null) return;
      s[to].push(s.shown);
      put(text);
    },
    [put],
  );
  // Closing the tab or opening another flow keeps what was typed.
  useEffect(() => () => void flush().catch(failed("Cannot save the flow")), [flush]);
  return { text: shown, change, undo: () => step("undo", "redo"), redo: () => step("redo", "undo"), flush };
}
