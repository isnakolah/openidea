/** What the `.http` editor extensions ask of where the text is: a file, or an endpoint's request. */
import { StateEffect } from "@codemirror/state";
import type { HttpExchange } from "@/platform/ipc";
import { stepRuns, type StepRun } from "../flowRun";
import type { HttpStep } from "../httpFile";
import { runHttp, runRequests, stopHttp } from "../httpRun";
import { httpDoc } from "../httpDoc";
import { selectStep } from "../open";
import { useRuns } from "../runs";

export interface SourceHost {
  /** Null for the text of an endpoint, which is in no file. */
  path: string | null;
  results(steps: readonly HttpStep[]): readonly (StepRun | null)[];
  exchanges(): Readonly<Record<string, HttpExchange>>;
  /** Something was sent or answered. */
  onResults(listener: () => void): () => void;
  /** By the number the backend counts with. */
  run(request: number): void;
  runAll?(): void;
  stop?(): void;
  /** The request being sent, and whether the whole file is. */
  sending(): { request: number | null; all: boolean } | null;
  /** A result at a line's end was pressed. */
  open?(step: number): void;
  /** The caret is in another request. */
  step?(step: number): void;
}

/** Results came: line ends, icons and hovers are read again. */
export const resultsChanged = StateEffect.define<null>();

export const fileHost = (path: string): SourceHost => ({
  path,
  results: (steps) => stepRuns(useRuns.getState().runs, path, steps),
  exchanges: () => useRuns.getState().exchanges,
  onResults: (listener) =>
    useRuns.subscribe((s, p) => {
      if (s.runs !== p.runs || s.exchanges !== p.exchanges || s.sending !== p.sending) listener();
    }),
  run: (request) => {
    const doc = httpDoc(path);
    if (doc) void runRequests(path, doc.text, { only: request });
  },
  runAll: () => void runHttp(path),
  stop: () => stopHttp(path),
  sending: () => {
    const { runs, sending } = useRuns.getState();
    if (sending[path] === undefined) return null;
    const run = runs.find((r) => r.info.file === path && !r.done);
    const now = run?.info.steps[run.current ?? 0];
    return { request: run?.info.only ?? (now?.file === path ? now.request : null), all: run?.info.only === null };
  },
  open: (step) => selectStep(path, step),
  step: (step) => selectStep(path, step),
});
