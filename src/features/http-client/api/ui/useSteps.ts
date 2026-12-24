/** Which step is open, and the one a failed run brings into view. */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { hasPrimaryModifier } from "@/platform/keymap";
import type { Outcome, StepRun } from "../flowRun";
import type { StepsDoc } from "./stepsDoc";

/** The chosen step is the open one, unless it was closed. */
export function useOpenStep(current: number, select: (at: number) => void) {
  const [closed, setClosed] = useState<number | null>(null);
  return {
    open: closed === current ? null : current,
    onOpen: (at: number, on: boolean) => {
      setClosed(on ? null : at);
      select(at);
    },
  };
}

/** A run that fails while it is watched opens the step it failed at. */
export function useFailedStep(results: readonly (StepRun | null)[], total: Outcome | null, open: (at: number) => void) {
  const at = total?.state === "failed" ? total.failedAt : null;
  const run = at === null ? null : results[at]!.run.info.id;
  const seen = useRef(run);
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    if (at === null || seen.current === run) return;
    seen.current = run;
    latest.current(at);
  }, [at, run]);
}

/** ⌘↩ runs the open step, or everything when none is; ⌘Z outside a field undoes the last change. */
export const onEditorKeys = (doc: StepsDoc, open: number | null, runAll: () => void) => (e: KeyboardEvent) => {
  if (!hasPrimaryModifier(e) || e.defaultPrevented) return;
  if (e.key === "Enter") {
    e.preventDefault();
    if (doc.sending) return;
    if (open === null) runAll();
    else doc.run({ only: open });
  } else if (e.key.toLowerCase() === "z" && !(e.target as HTMLElement).closest("input, textarea, .cm-editor")) {
    e.preventDefault();
    if (e.shiftKey) doc.redo();
    else doc.undo();
  }
};
