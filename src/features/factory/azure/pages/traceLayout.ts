/**
 * One request as a waterfall: each item of the operation on a row under the one that called it,
 * a bar from its start for as long as it took, an exception or a log line as a point. Also what
 * a person pastes to look a request up, and the request in a few sentences for the Lead. Pure.
 */
import { tx } from "@/platform/i18n";
import type { AzSpan, AzTrace } from "@/platform/ipc";
import { latency } from "./numbers";

export interface WaterfallRow {
  span: AzSpan;
  /** How many callers it has above it. */
  depth: number;
  /** Where it starts, in percent of the whole operation. */
  left: number;
  /** How long it took, in percent; 0 for a point. */
  width: number;
  /** An exception or a log line: a moment, not a while. */
  point: boolean;
}

export interface Waterfall {
  totalMs: number;
  rows: WaterfallRow[];
  /** Where the axis is marked, in ms from the start. */
  ticks: number[];
}

/** A bar is never thinner than this, in percent, so that a 1 ms call still shows. */
export const MIN_BAR = 0.6;

const isPoint = (span: AzSpan) => span.kind === "exception" || span.kind === "trace" || !((span.durationMs ?? 0) > 0);

/** Marks at 1, 2 or 5 times a power of ten, about `count` of them over `totalMs`. */
export function ticksOf(totalMs: number, count = 4): number[] {
  if (!(totalMs > 0)) return [0];
  const raw = totalMs / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const ticks: number[] = [];
  for (let t = 0; t <= totalMs + 1e-9; t += step) ticks.push(Number(t.toFixed(6)));
  return ticks;
}

/** The rows of `spans`: callers before what they called, each level in time order. */
export function waterfall(spans: readonly AzSpan[]): Waterfall {
  const totalMs = Math.max(
    1,
    ...spans.map((s) => (s.startMs ?? 0) + (isPoint(s) ? 0 : Math.max(0, s.durationMs ?? 0))),
  );
  const ids = new Set(spans.map((s) => s.id));
  const children = new Map<string | null, AzSpan[]>();
  for (const span of spans) {
    const parent = span.parentId && span.parentId !== span.id && ids.has(span.parentId) ? span.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), span]);
  }
  for (const list of children.values()) list.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
  const rows: WaterfallRow[] = [];
  const seen = new Set<AzSpan>();
  const visit = (span: AzSpan, depth: number) => {
    if (seen.has(span)) return;
    seen.add(span);
    const point = isPoint(span);
    const left = Math.min(100, Math.max(0, ((span.startMs ?? 0) / totalMs) * 100));
    const width = point ? 0 : Math.min(100 - left, Math.max(MIN_BAR, ((span.durationMs ?? 0) / totalMs) * 100));
    rows.push({ span, depth, left, width, point });
    for (const child of children.get(span.id) ?? []) visit(child, depth + 1);
  };
  for (const root of children.get(null) ?? []) visit(root, 0);
  // A loop of parents leaves spans no root reaches: they go last, as they came.
  for (const span of spans) visit(span, 0);
  return { totalMs, rows, ticks: ticksOf(totalMs) };
}

const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i;
const REQUEST_ID = /^\|([^.|]+)\./;
const OPERATION_ID = /^[A-Za-z0-9\-_.|:]{1,128}$/;

/** The operation id in what was pasted: the id itself, a W3C traceparent or a hierarchical Request-Id. */
export function operationIdOf(input: string): string | null {
  const text = input.trim().replace(/^["']|["']$/g, "");
  const parent = TRACEPARENT.exec(text);
  if (parent) return parent[1]!.toLowerCase();
  const request = REQUEST_ID.exec(text);
  if (request) return request[1]!;
  return OPERATION_ID.test(text) ? text : null;
}

/** The request the operation began with: the first one no other item called. */
export function rootRequest(trace: Pick<AzTrace, "spans">): AzSpan | null {
  const ids = new Set(trace.spans.map((s) => s.id));
  const requests = trace.spans.filter((s) => s.kind === "request");
  return requests.find((s) => !s.parentId || !ids.has(s.parentId)) ?? requests[0] ?? null;
}

/** Failed: said so, or answered with 400 or more. */
export function spanFailed(span: Pick<AzSpan, "kind" | "success" | "resultCode">): boolean {
  if (span.kind === "exception") return true;
  if (span.success === false) return true;
  const code = Number(span.resultCode);
  return span.kind === "request" && Number.isFinite(code) && code >= 400;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The request in a few sentences, for the Lead: what answered what, the exception, the calls that failed or took longest. */
export function traceSummary(trace: AzTrace, envLabel: string): string {
  const said: string[] = [];
  const root = rootRequest(trace);
  if (root) {
    const took = latency(root.durationMs ?? 0);
    said.push(
      root.resultCode
        ? tx`${root.name} answered ${root.resultCode} in ${took} on ${root.role} in ${envLabel}, at ${root.timestamp}.`
        : tx`${root.name} took ${took} on ${root.role} in ${envLabel}, at ${root.timestamp}.`,
    );
  }
  const exception = trace.spans.find((s) => s.kind === "exception");
  if (exception)
    said.push(
      exception.detail
        ? tx`Exception ${exception.name} on ${exception.role}: ${clip(exception.detail, 300)}`
        : tx`Exception ${exception.name} on ${exception.role}.`,
    );
  const calls = trace.spans.filter((s) => s.kind === "dependency");
  for (const call of calls.filter(spanFailed).slice(0, 3))
    said.push(
      tx`The call ${call.name} to ${call.target ?? call.role} failed with ${call.resultCode ?? "?"} after ${latency(call.durationMs ?? 0)}.`,
    );
  const slowest = [...calls].sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))[0];
  if (slowest && !spanFailed(slowest))
    said.push(
      tx`The slowest call was ${slowest.name} to ${slowest.target ?? slowest.role}: ${latency(slowest.durationMs ?? 0)}.`,
    );
  said.push(tx`Operation id: ${trace.operationId}`);
  return said.join("\n");
}
