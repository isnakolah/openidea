/**
 * Runs of requests and flows as they happen. The user's and Claude's arrive the same way
 * (`IdeEvent::HttpRun`), so whatever an agent sends can be followed here.
 */
import { create } from "zustand";
import {
  call,
  commands,
  nextRequestId,
  onIdeEvent,
  type HttpExchange,
  type HttpRunEvent,
  type HttpRunInfo,
  type HttpRunRequest,
  type HttpRunResult,
  type HttpRunStep,
  type HttpStepResult,
  type RequestId,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { forgetTraces, readTrace } from "./trace";

export interface Run {
  info: HttpRunInfo;
  /** By step; null until it answered. */
  results: (HttpStepResult | null)[];
  /** The step being sent. */
  current: number | null;
  /** Trace ids of the requests sent so far, the open one included. */
  traces: readonly string[];
  done: boolean;
  passed: boolean;
  stopped: boolean;
  totalMs: number;
  /** The text of its file as it was sent; not known of a run another window or an agent started. */
  text?: string;
}

/** A flow's last run, kept between sessions. */
export interface FlowResult {
  passed: boolean;
  /** 1-based, in the flow's own steps. */
  failedAt: number | null;
  /** How many the file had. */
  steps: number;
  totalMs: number;
  at: number;
}

interface RunsState {
  /** Newest first. */
  runs: readonly Run[];
  exchanges: Readonly<Record<string, HttpExchange>>;
  flows: Readonly<Record<string, FlowResult>>;
  /** The cancellable request of each run the user started, by run key. */
  sending: Readonly<Record<string, RequestId>>;
}

const MAX_RUNS = 60;
const MAX_EXCHANGES = 80;
const FLOWS_KEY = "openidea.api.flowResults.v1";

function readFlows(): Record<string, FlowResult> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(FLOWS_KEY) ?? "{}") as Record<string, FlowResult>;
  } catch {
    return {};
  }
}

export const useRuns = create<RunsState>(() => ({ runs: [], exchanges: {}, flows: readFlows(), sending: {} }));

/** What was sent under a path, until the run says that it started. */
const starting = new Map<string, string>();

export const newRun = (info: HttpRunInfo): Run => ({
  info,
  text: info.agent === null ? starting.get(info.file ?? "") : undefined,
  results: info.steps.map(() => null),
  current: null,
  traces: [],
  done: false,
  passed: false,
  stopped: false,
  totalMs: 0,
});

/** `run` after `event`. */
export function advance(run: Run, event: Exclude<HttpRunEvent, { type: "started" | "held" }>): Run {
  switch (event.type) {
    case "stepStarted":
      return { ...run, current: event.step };
    case "stepSent":
      return { ...run, traces: [...run.traces, event.traceId] };
    case "stepDone": {
      const results = [...run.results];
      results[event.result.step] = event.result;
      return { ...run, results, current: run.current === event.result.step ? null : run.current };
    }
    case "finished":
      return {
        ...run,
        done: true,
        current: null,
        passed: event.passed,
        stopped: event.stopped,
        totalMs: event.totalMs ?? 0,
      };
  }
}

/** The step a run was asked for: the request itself, after what it needed. */
export const targetStep = (run: Run) => Math.max(0, run.info.steps.length - 1);

/** What a person calls a step: its `###` title, else its name, else the request itself. */
export const stepName = (s: Pick<HttpRunStep, "title" | "name" | "method" | "url">): string =>
  s.title ?? s.name ?? `${s.method} ${s.url}`;

/** The steps of the flow itself, without what `# @needs` put before them. */
export const ownSteps = (run: Run) => run.info.steps.flatMap((s, i) => (s.neededBy === null ? [i] : []));

export function firstFailure(run: Run): number | null {
  const at = run.results.findIndex((r) => r?.state === "failed");
  return at < 0 ? null : at;
}

/** What a flow did last; a flow that got or lost a step since says nothing yet. */
export function lastResult(
  flows: RunsState["flows"],
  file: { path: string; flow: { steps: readonly unknown[] } },
): FlowResult | undefined {
  const last = flows[file.path];
  return last?.steps === file.flow.steps.length ? last : undefined;
}

/** How a flow's run ended; null for a run of one request. */
export function flowResult(run: Run): FlowResult | null {
  if (!run.done || run.info.only !== null || !run.info.file) return null;
  const own = ownSteps(run);
  const failed = firstFailure(run);
  // Nothing was asked of a stopped API: what the flow did last still stands.
  if (failed !== null && unreached(run.results[failed]!)) return null;
  // Nor did a flow fail because someone stopped it.
  if (failed === null && run.stopped) return null;
  return {
    passed: run.passed,
    failedAt:
      failed === null
        ? null
        : // By its place in the file: a rerun from a later step doesn't start counting again.
          run.info.steps[own.find((i) => i >= failed) ?? failed]!.request + 1,
    steps: Math.max(...own.map((i) => run.info.steps[i]!.request)) + 1,
    totalMs: run.totalMs,
    at: run.info.startedMs ?? 0,
  };
}

export function apply(event: HttpRunEvent): void {
  if (event.type === "started") {
    useRuns.setState((s) => ({
      runs: [newRun(event.run), ...s.runs.filter((r) => r.info.id !== event.run.id)].slice(0, MAX_RUNS),
    }));
    return;
  }
  if (event.type === "held") {
    // Its own window answers; another one only sees the run.
    const wait = holds.get(event.hold);
    if (wait) void wait().finally(() => void commands.httpContinue(event.hold));
    return;
  }
  useRuns.setState((s) => {
    const runs = s.runs.map((r) => (r.info.id === event.run ? advance(r, event) : r));
    if (event.type !== "finished") return { runs };
    const run = runs.find((r) => r.info.id === event.run);
    const result = run && flowResult(run);
    return result ? { runs, flows: { ...s.flows, [run.info.file!]: result } } : { runs };
  });
  if (event.type === "stepDone") {
    if (event.result.exchange) void loadExchange(event.result.exchange);
    if (event.result.traceId) readTrace(event.result.traceId);
  }
}

export async function loadExchange(id: string): Promise<HttpExchange | null> {
  const known = useRuns.getState().exchanges[id];
  if (known) return known;
  try {
    const exchange = await call(commands.httpHistoryGet(id));
    useRuns.setState((s) => {
      const kept = Object.entries(s.exchanges).slice(-MAX_EXCHANGES + 1);
      return { exchanges: { ...Object.fromEntries(kept), [id]: exchange } };
    });
    return exchange;
  } catch {
    return null;
  }
}

/** What to do while a run waits before its last request, by the name it waits under. */
const holds = new Map<string, () => Promise<unknown>>();

/** Sends a request or runs a flow; `beforeLast` is awaited once what the last request needs is done. `key` names what is sent, so Send turns into Stop there. */
export async function startRun(
  key: string,
  request: Partial<HttpRunRequest> & { text: string },
  agent: string | null = null,
  beforeLast?: () => Promise<unknown>,
): Promise<HttpRunResult> {
  stopRun(key);
  const id = nextRequestId();
  const hold = beforeLast ? `${key}#${id}` : null;
  if (beforeLast) holds.set(hold!, beforeLast);
  if (request.path) starting.set(request.path, request.text);
  useRuns.setState((s) => ({ sending: { ...s.sending, [key]: id } }));
  try {
    return await call(
      commands.httpRun(
        id,
        {
          path: null,
          only: null,
          from: null,
          env: null,
          envDir: null,
          profile: null,
          overrides: [],
          address: null,
          prove: false,
          title: null,
          hold,
          holdAt: null,
          ...request,
        },
        agent,
      ),
    );
  } finally {
    if (hold) holds.delete(hold);
    if (request.path && starting.get(request.path) === request.text) starting.delete(request.path);
    useRuns.setState((s) => {
      if (s.sending[key] !== id) return s;
      const { [key]: _, ...sending } = s.sending;
      return { sending };
    });
  }
}

export function stopRun(key: string): void {
  const id = useRuns.getState().sending[key];
  if (id !== undefined) void commands.cancelRequest(id);
}

export type Trouble = "notRunning" | "certificate" | "signIn" | null;

/** Why a request could not be sent, when there is something to press about it. */
export function troubleOf(result: Pick<HttpStepResult, "error" | "status"> | null): Trouble {
  if (!result?.error || result.status !== null) return null;
  if (/certificate|UnknownIssuer|self.signed/i.test(result.error)) return "certificate";
  // Before the sign-in: an address such as `/auth/sign-in` is part of the message.
  if (
    /connection refused|tcp connect|error trying to connect|connection (?:closed|reset)|timed out/i.test(result.error)
  )
    return "notRunning";
  return /sign(?:ed)? in|sign-in/i.test(result.error) ? "signIn" : null;
}

/** A 404 a check asked for is no failure. */
export const wentWell = (r: HttpStepResult): boolean =>
  r.state !== "failed" && r.status !== null && (r.status < 400 || r.checks.length > 0);

/** The request met no API at all, so it says nothing about the API's answers. */
export const unreached = (result: Pick<HttpStepResult, "error" | "status">): boolean =>
  ["notRunning", "certificate"].includes(troubleOf(result) ?? "");

/**
 * The result to show for a request: the newest one that was asked for itself. Without one, the
 * newest a flow or another request had on the way, and there an answer before an expected error.
 */
export function latestFor(runs: readonly Run[], is: (step: HttpRunStep) => boolean): { run: Run; step: number } | null {
  for (const run of runs) {
    const step = run.info.only === null ? undefined : ownSteps(run).findLast((i) => is(run.info.steps[i]!));
    if (step !== undefined) return { run, step };
  }
  for (const run of runs) {
    const steps = run.info.steps.flatMap((s, i) => (is(s) ? [i] : []));
    const answered = steps.findLast((i) => (run.results[i]?.status ?? 500) < 400);
    const step = answered ?? steps.at(-1);
    if (step !== undefined) return { run, step };
  }
  return null;
}

export function installRuns(): () => void {
  const offEvents = onIdeEvent("httpRun", (e) => apply(e.event));
  const offResults = useRuns.subscribe((s, prev) => {
    if (s.flows === prev.flows) return;
    try {
      globalThis.localStorage?.setItem(FLOWS_KEY, JSON.stringify(s.flows));
    } catch {
      // Only the last results' marks are lost.
    }
  });
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project?.root === prev.project?.root) return;
    for (const key of Object.keys(useRuns.getState().sending)) stopRun(key);
    useRuns.setState({ runs: [], exchanges: {}, sending: {} });
    forgetTraces();
  });
  return () => {
    offEvents();
    offResults();
    offProject();
  };
}
