/** A run as a waterfall: when each request went, and what its time went into. */
import type { HttpStepResult } from "@/platform/ipc";
import { sqlSummary } from "@/platform/serverLog";
import { stepName, targetStep, type Run } from "./runs";
import type { Trace } from "./trace";

export type SpanKind = "api" | "sql" | "signIn";

/** ms from the start of the run. */
export interface Span {
  kind: SpanKind;
  from: number;
  to: number;
}

export interface Bar {
  step: number;
  from: number;
  to: number;
  spans: Span[];
}

/** A line under the selected request: its handler, then each query. */
export interface Detail {
  label: string;
  kind: "api" | "sql";
  ms: number;
  /** Null when only how long it took is known, not when. */
  at: { from: number; to: number } | null;
  query?: number;
}

const startOf = (r: HttpStepResult) => r.startMs ?? 0;
const took = (r: HttpStepResult) => r.totalMs ?? 0;
const signing = (r: HttpStepResult) => r.signIn?.ms ?? 0;

const DAY = 86_400_000;
/** More than this off, and the log's clock isn't this machine's (a container in UTC). */
const DRIFT = 1500;

/** A query's end as ms from the start of the run. Log lines only have the time of day. */
function queryEnd(at: number | null, startedMs: number): number | null {
  if (at === null) return null;
  if (at > DAY) return at - startedMs;
  const start = new Date(startedMs);
  const midnight =
    startedMs -
    (start.getHours() * 3_600_000 + start.getMinutes() * 60_000 + start.getSeconds() * 1000 + start.getMilliseconds());
  const end = midnight + at - startedMs;
  return end < -DAY / 2 ? end + DAY : end;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

interface Server {
  from: number;
  to: number;
  /** The queries with a known place, in order. */
  queries: { index: number; from: number; to: number }[];
}

function server(result: HttpStepResult, trace: Trace | null, startedMs: number): Server {
  const start = startOf(result) + signing(result);
  const end = startOf(result) + took(result);
  const ended = trace?.endedAt == null ? null : trace.endedAt - startedMs;
  // The answer arrives before the API is done with the request now and then: the bar is the request's.
  const to = ended === null ? end : clamp(ended, start, end);
  const from = ended === null || trace?.serverMs == null ? start : clamp(to - trace.serverMs, start, to);
  const queries = (trace?.queries ?? []).flatMap((q, index) => {
    const at = queryEnd(q.at, startedMs);
    if (at === null || q.ms === null || at < from - DRIFT || at > to + DRIFT) return [];
    const qTo = clamp(at, from, to);
    return [{ index, from: clamp(at - q.ms, from, qTo), to: qTo }];
  });
  return { from, to, queries: queries.sort((a, b) => a.from - b.from) };
}

export function bars(run: Run, traceOf: (id: string | null) => Trace | null): Bar[] {
  return run.results.flatMap((result, step) => {
    if (!result || result.status === null) return [];
    const trace = traceOf(result.traceId);
    const own = server(result, trace, run.info.startedMs ?? 0);
    const spans: Span[] = [];
    if (signing(result) > 0.5)
      spans.push({ kind: "signIn", from: startOf(result), to: startOf(result) + signing(result) });
    const first = startOf(result) + signing(result);
    const last = startOf(result) + took(result);
    let at = first;
    for (const q of own.queries) {
      if (q.from > at) spans.push({ kind: "api", from: at, to: q.from });
      if (q.to > Math.max(at, q.from)) spans.push({ kind: "sql", from: Math.max(at, q.from), to: q.to });
      at = Math.max(at, q.to);
    }
    if (last > at || !spans.length) spans.push({ kind: "api", from: at, to: last });
    return [{ step, from: startOf(result), to: last, spans }];
  });
}

/** What the request `step` was made of. */
export function details(run: Run, step: number, trace: Trace | null, handler: string | null): Detail[] {
  const result = run.results[step];
  if (!result || result.status === null || !trace) return [];
  const own = server(result, trace, run.info.startedMs ?? 0);
  const placed = new Map(own.queries.map((q) => [q.index, q]));
  return [
    ...(trace.serverMs !== null
      ? [
          {
            label: handler ?? "handler",
            kind: "api" as const,
            ms: trace.serverMs,
            at: trace.endedAt === null ? null : { from: own.from, to: own.to },
          },
        ]
      : []),
    ...trace.queries.map((q, query) => {
      const at = placed.get(query);
      return {
        label: sqlSummary(q),
        kind: "sql" as const,
        ms: q.ms ?? 0,
        at: at ? { from: at.from, to: at.to } : null,
        query,
      };
    }),
  ];
}

/** Round marks from 0 to just over `total`: 0, 50, 100… */
export function ticks(total: number, wanted = 4): number[] {
  if (!(total > 0)) return [0];
  const rough = total / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const out = [0];
  while (out.at(-1)! < total) out.push(out.length * step);
  return out;
}

/** How much of the run went into signing in. */
export function signInMs(run: Run): number {
  return run.results.reduce((sum, r, i) => {
    if (!r) return sum;
    const step = run.info.steps[i]!;
    const is =
      /(?:log-?in|sign-?in|token)\/?(?:\?|$)/i.test(step.url) && step.method === "POST" && step.neededBy !== null;
    return sum + (is ? took(r) : signing(r));
  }, 0);
}

export function runTotal(run: Run): number {
  return run.done ? run.totalMs : Math.max(0, ...run.results.map((r) => (r ? startOf(r) + took(r) : 0)));
}

/** The waterfall in words: Show as Text, and what Claude gets. */
export function asText(run: Run, traceOf: (id: string | null) => Trace | null): string {
  const round = (n: number) => `${Math.round(n)} ms`;
  const lines = run.info.steps.map((s, i) => {
    const r = run.results[i];
    const name = `${i + 1}. ${stepName(s)}`;
    if (!r || r.status === null) return `${name}: ${r?.error ?? "not run"}`;
    const trace = traceOf(r.traceId);
    const sql = trace?.queries.length
      ? `, ${trace.queries.length} queries ${round(trace.queries.reduce((a, q) => a + (q.ms ?? 0), 0))}`
      : "";
    return `${name}: ${r.state}, ${r.status}, from ${round(startOf(r))}, ${round(took(r))}${sql}`;
  });
  return [`${run.info.title}: ${round(runTotal(run))}`, ...lines].join("\n");
}

/** The step to look at first: the one that failed, else the one the run was for. */
export function startStep(run: Run): number {
  const failed = run.results.findIndex((r) => r?.state === "failed");
  return failed >= 0 ? failed : targetStep(run);
}
