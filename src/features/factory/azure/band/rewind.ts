/**
 * The rewind: the last day in 5-minute steps, from one bounded aggregate. Each step has each role's
 * requests and the hour's calls between services; quiet stretches are marked, and the changes of the
 * day (deploys, config changes, alerts, failed operations) sit on the slider as marks. Pure.
 */
import { tx } from "@/platform/i18n";
import type { AzActivity, AzAppSummary, AzFiredAlert } from "@/platform/ipc";
import type { AzState } from "../parts/Mark";
import { shareState, type MapGraph } from "./graph";
import { BUCKET_MINUTES, DAY_MINUTES, EDGE_BUCKET_MINUTES, type RewindRow } from "./kql";

const MINUTE = 60_000;

export interface Totals {
  calls: number;
  failed: number;
  p95: number;
}

export interface Step {
  /** Its start, in ms. */
  t: number;
  /** By role, lower-case. */
  roles: ReadonlyMap<string, Totals>;
  calls: number;
  failed: number;
}

export interface QuietSpan {
  /** Indexes of the first and the last quiet step. */
  from: number;
  to: number;
}

export interface Rewind {
  steps: Step[];
  /** By the start of each hour: calls by `role\ntarget`, lower-case. */
  hours: ReadonlyMap<number, ReadonlyMap<string, Totals>>;
  quiet: QuietSpan[];
  /** Nothing was asked of the apps all day. */
  silent: boolean;
  stepMs: number;
}

/** Quiet for at least this many steps (15 minutes) is a quiet stretch. */
const QUIET_STEPS = 3;

const plus = (a: Totals | undefined, b: Totals): Totals =>
  a
    ? { calls: a.calls + b.calls, failed: a.failed + b.failed, p95: Math.max(a.p95, b.p95) }
    : { calls: b.calls, failed: b.failed, p95: b.p95 };

/** The steps of the day up to `now`: every step is there, quiet ones with nothing. */
export function bucketRewind(
  rows: readonly RewindRow[],
  now: number,
  minutes = DAY_MINUTES,
  stepMinutes = BUCKET_MINUTES,
): Rewind {
  const stepMs = stepMinutes * MINUTE;
  const count = Math.max(1, Math.round(minutes / stepMinutes));
  const lastStart = Math.floor(now / stepMs) * stepMs;
  const first = lastStart - (count - 1) * stepMs;
  const roles: Map<string, Totals>[] = Array.from({ length: count }, () => new Map());
  const hours = new Map<number, Map<string, Totals>>();
  const hourMs = EDGE_BUCKET_MINUTES * MINUTE;
  for (const r of rows) {
    if (r.part === "role") {
      const i = Math.floor((r.t - first) / stepMs);
      if (i < 0 || i >= count) continue;
      const key = r.role.toLowerCase();
      roles[i]!.set(key, plus(roles[i]!.get(key), r));
    } else {
      const hour = Math.floor(r.t / hourMs) * hourMs;
      const map = hours.get(hour) ?? new Map<string, Totals>();
      const key = `${r.role}\n${r.target}`.toLowerCase();
      map.set(key, plus(map.get(key), r));
      hours.set(hour, map);
    }
  }
  const steps = roles.map((map, i): Step => {
    let calls = 0;
    let failed = 0;
    for (const v of map.values()) {
      calls += v.calls;
      failed += v.failed;
    }
    return { t: first + i * stepMs, roles: map, calls, failed };
  });
  const quiet: QuietSpan[] = [];
  let start = -1;
  steps.forEach((s, i) => {
    if (s.calls === 0 && start < 0) start = i;
    if ((s.calls > 0 || i === steps.length - 1) && start >= 0) {
      const end = s.calls > 0 ? i - 1 : i;
      if (end - start + 1 >= QUIET_STEPS) quiet.push({ from: start, to: end });
      start = -1;
    }
  });
  return { steps, hours, quiet, silent: steps.every((s) => s.calls === 0), stepMs };
}

/** The step a time falls in; the last one for anything later. */
export function stepAt(rewind: Rewind, t: number): number {
  const first = rewind.steps[0]?.t ?? 0;
  return Math.min(rewind.steps.length - 1, Math.max(0, Math.floor((t - first) / rewind.stepMs)));
}

/** How the map looks at one step: each node's state and calls, each edge's calls. */
export interface FrameCell extends Totals {
  state: AzState;
}

export interface MapFrame {
  nodes: ReadonlyMap<string, FrameCell>;
  edges: ReadonlyMap<string, FrameCell>;
}

/** The map at step `index`: apps by their requests in that step, calls by the hour it is in. */
export function frameAt(graph: MapGraph, rewind: Rewind, index: number): MapFrame {
  const step = rewind.steps[index];
  const nodes = new Map<string, FrameCell>();
  const edges = new Map<string, FrameCell>();
  const cell = (t: Totals | undefined, state?: AzState): FrameCell => ({
    calls: t?.calls ?? 0,
    failed: t?.failed ?? 0,
    p95: t?.p95 ?? 0,
    state: state ?? (t ? shareState(t.calls, t.failed, t.p95) : "healthy"),
  });
  if (!step) return { nodes, edges };
  const hourMs = EDGE_BUCKET_MINUTES * MINUTE;
  const hour = rewind.hours.get(Math.floor(step.t / hourMs) * hourMs);
  const nodeTotals = new Map<string, Totals>();
  for (const [role, totals] of step.roles) {
    const id = graph.roleIds[role];
    if (id) nodeTotals.set(id, plus(nodeTotals.get(id), totals));
  }
  const edgeTotals = new Map<string, Totals>();
  for (const [key, totals] of hour ?? []) {
    const [role = "", target = ""] = key.split("\n");
    const from = graph.roleIds[role];
    const to = graph.targetIds[target];
    if (!from || !to) continue;
    const e = graph.edges.find((x) => (x.from === from && x.to === to) || (x.async && x.from === to && x.to === from));
    if (!e) continue;
    edgeTotals.set(e.id, plus(edgeTotals.get(e.id), totals));
    if (!graph.nodes.some((n) => n.id === to && (n.kind === "app" || n.kind === "role")))
      nodeTotals.set(to, plus(nodeTotals.get(to), totals));
  }
  for (const n of graph.nodes) {
    const t = nodeTotals.get(n.id);
    nodes.set(n.id, n.kind === "outside" || n.kind === "registry" ? cell(t, n.state) : cell(t));
  }
  for (const e of graph.edges) edges.set(e.id, cell(edgeTotals.get(e.id)));
  return { nodes, edges };
}

export type MarkKind = "deploy" | "config" | "alert" | "failed";

export interface RewindMark {
  t: number;
  index: number;
  kind: MarkKind;
  text: string;
}

/** Marks closer than this many steps fold into one, once there are many. */
const DENSE = 40;

export interface MarkGroup {
  index: number;
  /** The worst kind among them: failed, alert, deploy, config. */
  kind: MarkKind;
  marks: RewindMark[];
}

const KIND_RANK: readonly MarkKind[] = ["failed", "alert", "deploy", "config"];

/** "ca-x-api--0000100" → "0000100". */
export const revisionShort = (name: string): string => name.split("--").at(-1) || name;

const lowerHas = (text: string, ...needles: string[]) => needles.some((n) => text.toLowerCase().includes(n));

/** The changes of the window, as marks on the slider. */
export function rewindMarks(input: {
  rewind: Rewind;
  env: string;
  alerts: readonly AzFiredAlert[];
  activity: readonly AzActivity[];
  apps: readonly AzAppSummary[];
}): RewindMark[] {
  const { rewind } = input;
  const first = rewind.steps[0]?.t ?? 0;
  const end = (rewind.steps.at(-1)?.t ?? 0) + rewind.stepMs;
  const out: RewindMark[] = [];
  const put = (at: string, kind: MarkKind, text: string) => {
    const t = Date.parse(at);
    if (Number.isNaN(t) || t < first || t >= end) return;
    out.push({ t, index: stepAt(rewind, t), kind, text });
  };
  for (const a of input.alerts)
    if (!a.environment || a.environment === input.env) put(a.startedAt, "alert", tx`${a.name} fired`);
  for (const app of input.apps)
    for (const r of app.revisions) {
      const role = app.role || app.name;
      const revision = revisionShort(r.name);
      put(r.createdTime, "deploy", tx`${role} ${revision} created`);
    }
  for (const a of input.activity) {
    if (lowerHas(a.status, "fail")) put(a.at, "failed", tx`${a.operation} failed on ${a.resource}`);
    else if (lowerHas(`${a.resourceType} ${a.operation}`, "appconfiguration", "configurationstores", "keyvalue"))
      put(a.at, "config", tx`${a.operation} on ${a.resource}`);
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Marks by step; when there are many, by stretches of steps so that they stay apart on the slider. */
export function groupMarks(marks: readonly RewindMark[], steps: number): MarkGroup[] {
  const span = marks.length > DENSE ? Math.max(1, Math.ceil(steps / DENSE)) : 1;
  const groups = new Map<number, MarkGroup>();
  for (const m of marks) {
    const at = Math.floor(m.index / span) * span;
    const g = groups.get(at) ?? { index: m.index, kind: m.kind, marks: [] };
    g.marks.push(m);
    if (KIND_RANK.indexOf(m.kind) < KIND_RANK.indexOf(g.kind)) g.kind = m.kind;
    groups.set(at, g);
  }
  return [...groups.values()].sort((a, b) => a.index - b.index);
}

export interface ActivityCurve {
  /** Requests per step, 0 to 1 of the busiest step, smoothed. */
  calls: number[];
  /** Failed requests per step, on the same scale. */
  failed: number[];
}

/** The rewind's activity graph: the higher, the more happened. Square-root scaled, so that a quiet day still shows. */
export function activityCurve(rewind: Rewind): ActivityCurve {
  const smooth = (values: number[]) =>
    values.map((_, i) => {
      const near = values.slice(Math.max(0, i - 1), i + 2);
      return near.reduce((a, b) => a + b, 0) / near.length;
    });
  const calls = smooth(rewind.steps.map((s) => Math.sqrt(s.calls)));
  const failed = smooth(rewind.steps.map((s) => Math.sqrt(s.failed)));
  const top = Math.max(0, ...calls);
  const scale = (v: number) => (top > 0 ? Math.min(1, v / top) : 0);
  return { calls: calls.map(scale), failed: failed.map(scale) };
}

/** Steps between two stops, at least: stops closer than this are one stretch. */
const STOP_GAP = 6;

/**
 * Where something happened, to jump to: each mark group, and each peak of requests well above the day's usual,
 * by step index in order.
 */
export function activityStops(rewind: Rewind, groups: readonly MarkGroup[]): number[] {
  const calls = rewind.steps.map((s) => s.calls);
  const busy = calls.filter((c) => c > 0).sort((a, b) => a - b);
  const usual = busy[Math.floor(busy.length / 2)] ?? 0;
  const peaks = calls.flatMap((c, i) =>
    usual > 0 && c >= usual * 2 && c >= (calls[i - 1] ?? 0) && c > (calls[i + 1] ?? 0) ? [i] : [],
  );
  const failing = rewind.steps.flatMap((s, i) => (s.failed > 0 && !(rewind.steps[i - 1]?.failed ?? 0) ? [i] : []));
  const all = [...new Set([...groups.map((g) => g.index), ...peaks, ...failing])].sort((a, b) => a - b);
  return all.filter((i, n) => n === 0 || i - all[n - 1]! >= STOP_GAP);
}

/** The next stop after step `at`, or the one before it; `null` when there is none that way. */
export function nextStop(stops: readonly number[], at: number, way: 1 | -1): number | null {
  const found = way === 1 ? stops.find((s) => s > at) : stops.findLast((s) => s < at);
  return found ?? null;
}

/** The last 15 minutes had requests: requests move on the map. */
export const busyNow = (rewind: Rewind): boolean => rewind.steps.slice(-QUIET_STEPS).some((s) => s.calls > 0);

/** The lines that carried calls at step `index` (the current hour's, for the last step); none while it was quiet. */
export function activeEdges(graph: MapGraph, rewind: Rewind, index: number): Set<string> {
  const near = rewind.steps.slice(Math.max(0, index - QUIET_STEPS + 1), index + 1);
  if (!near.some((s) => s.calls > 0)) return new Set();
  const frame = frameAt(graph, rewind, index);
  const out = new Set<string>();
  for (const [id, cell] of frame.edges) if (cell.calls > 0) out.add(id);
  // Requests from outside have no dependency row: their lines move when the apps they reach were called.
  for (const e of graph.edges) if (e.from === "outside" && (frame.nodes.get(e.to)?.calls ?? 0) > 0) out.add(e.id);
  return out;
}
