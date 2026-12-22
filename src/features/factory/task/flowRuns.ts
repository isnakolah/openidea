/** Runs of flows made while this window is open, with what each step sent and caused. */
import { create } from "zustand";
import {
  call,
  commands,
  isTauri,
  onIdeEvent,
  type HttpRunEvent,
  type HttpRunInfo,
  type HttpStepResult,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import type { FlowRunData } from "./flows";

export interface LiveRun extends FlowRunData {
  id: string;
  startedMs: number;
  /** The agent's session that runs it; null for the person. */
  agent: string | null;
}

/** Newest first, by the flow's absolute path. */
export const useFlowRuns = create<{ byPath: Readonly<Record<string, readonly LiveRun[]>> }>(() => ({ byPath: {} }));

const KEEP = 6;
/** An API writes down what it did a moment after its answer. */
const TRACE_DELAYS = [80, 500, 1500];

const change = (id: string, next: (run: LiveRun) => LiveRun) =>
  useFlowRuns.setState((s) => {
    const entry = Object.entries(s.byPath).find(([, runs]) => runs.some((r) => r.id === id));
    if (!entry) return s;
    return { byPath: { ...s.byPath, [entry[0]]: entry[1].map((r) => (r.id === id ? next(r) : r)) } };
  });

const put = <T>(list: readonly T[], at: number, value: T): T[] => list.map((v, i) => (i === at ? value : v));

function begin(info: HttpRunInfo): void {
  const { file, only } = info;
  // A single request is no run of the flow.
  if (!file || only !== null) return;
  const none = info.steps.map(() => null);
  const run: LiveRun = {
    id: info.id,
    startedMs: info.startedMs ?? 0,
    agent: info.agent,
    text: null,
    steps: info.steps,
    results: none,
    exchanges: none,
    traces: none,
    current: null,
    done: false,
  };
  useFlowRuns.setState((s) => ({ byPath: { ...s.byPath, [file]: [run, ...(s.byPath[file] ?? [])].slice(0, KEEP) } }));
  if (!isTauri()) return;
  void call(commands.fsReadText(file)).then(
    (text) => change(info.id, (r) => ({ ...r, text })),
    () => undefined,
  );
}

async function readStep(id: string, { step, exchange, traceId }: HttpStepResult): Promise<void> {
  if (!isTauri()) return;
  if (exchange) {
    const read = await call(commands.httpHistoryGet(exchange)).catch(() => null);
    if (read) change(id, (r) => ({ ...r, exchanges: put(r.exchanges, step, read) }));
  }
  if (!traceId) return;
  for (const delay of TRACE_DELAYS) {
    // oxlint-disable-next-line no-await-in-loop -- asks again until the API has told
    await new Promise((done) => setTimeout(done, delay));
    // oxlint-disable-next-line no-await-in-loop
    const trace = await call(commands.httpTrace(traceId)).catch(() => null);
    if (!trace?.watching) return;
    if (trace.entries.length) change(id, (r) => ({ ...r, traces: put(r.traces, step, trace) }));
    if (trace.entries.some((e) => e.kind === "request")) return;
  }
}

export function applyRun(event: HttpRunEvent): void {
  switch (event.type) {
    case "started":
      return begin(event.run);
    case "stepStarted":
      return change(event.run, (r) => ({ ...r, current: event.step }));
    case "stepDone":
      change(event.run, (r) => ({ ...r, current: null, results: put(r.results, event.result.step, event.result) }));
      return void readStep(event.run, event.result);
    case "finished":
      return change(event.run, (r) => ({ ...r, current: null, done: true }));
    default:
      return;
  }
}

export function followFlowRuns(): () => void {
  const offRuns = onIdeEvent("httpRun", (e) => applyRun(e.event));
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root !== before.project?.root) useFlowRuns.setState({ byPath: {} });
  });
  return () => {
    offRuns();
    offProject();
  };
}
