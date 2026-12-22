/** Debugging one step of a flow: the API under the debugger, a stop in its handler, and the flow waiting. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { readableLog, sqlSummary } from "@/platform/serverLog";
import { useNetworkRequestLinker, type NetworkSourceRef } from "@/workbench/contributions";
import { endpointOf, pathOf } from "./cover";
import { readText } from "./files";
import { debugSession, entries, useApi } from "./project";
import { stopRun } from "./runs";
import { runFlow, sendDraft, startApi, useDrafts } from "./send";
import { clock, type Trace } from "./trace";

export interface Passed {
  path: string;
  line: number;
  /** "route", "filter", "handler". */
  role: string;
  label: string;
  /** Runs before the handler: a stop in the handler means it let the request through. */
  filter?: boolean;
}

interface Debugging {
  path: string;
  title: string;
  step: number;
  /** What the request goes through, in order. */
  through: Passed[];
}

export const useDebugging = create<{ now: Debugging | null }>(() => ({ now: null }));

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The first statement in the body after `line` (0-based): where a stop shows the arguments and nothing has happened yet. */
export function firstStatement(text: string, line: number): number {
  const lines = text.split("\n");
  for (let i = line; i < Math.min(lines.length, line + 40); i++) {
    const code = lines[i]!.trim();
    // `=> await …`: the expression is the body.
    if (/=>\s*(?:await\b|[\w(]).*$/.test(code) && !/[,(]\s*$/.test(code)) return i;
    if (
      /=>\s*$/.test(code) ||
      /\{\s*$/.test(code) ||
      (/:\s*$/.test(code) && /^\s*(?:async\s+)?def\b/.test(lines[line]!))
    ) {
      for (let j = i + 1; j < Math.min(lines.length, i + 30); j++) {
        const next = lines[j]!.trim();
        if (next && next !== "{" && !/^(?:\/\/|\/\*|\*|#|"""|''')/.test(next)) return j;
      }
      return i;
    }
  }
  return line;
}

const FILTERS: readonly RegExp[] = [
  /\.AddEndpointFilter<\s*([\w.]+)/,
  /\.(RequireAuthorization|RequireRateLimiting)\(/,
  /\[(Authorize|EnableRateLimiting)\b/,
  /\[(?:ServiceFilter|TypeFilter)(?:<([\w.]+)>|\(\s*typeof\(([\w.]+)\))/,
  /@(PreAuthorize|Secured|RolesAllowed|login_required|permission_required|jwt_required)\b/,
  /\b(?:Depends|Security)\(\s*([\w.]+)/,
];

/**
 * What a request passes before its handler runs, as the mapping at `line` (0-based) says: the chain
 * after a minimal API's `Map…(`, the attributes and decorators around a method.
 */
export function filtersAt(text: string, line: number): { name: string; line: number }[] {
  const lines = text.split("\n");
  const annotation = (i: number) => /^\s*[[@]/.test(lines[i] ?? "");
  let from = line;
  while (from > 0 && annotation(from - 1)) from--;
  let to = line;
  if (/\bMap\w*\(/.test(lines[line] ?? ""))
    while (to < lines.length - 1 && to < line + 60 && !/;\s*$/.test(lines[to]!)) to++;
  else {
    while (to < lines.length - 1 && annotation(to)) to++;
    // The method's own parameters: FastAPI's dependencies are among them.
    while (to < lines.length - 1 && to < line + 20 && !/[{:;]\s*$/.test(lines[to]!)) to++;
  }
  const out: { name: string; line: number }[] = [];
  for (let i = from; i <= to; i++)
    for (const pattern of FILTERS)
      for (const m of lines[i]!.matchAll(new RegExp(pattern, "g"))) {
        const name = (m[1] ?? m[2])!.split(".").at(-1)!;
        if (!out.some((o) => o.name === name)) out.push({ name, line: i });
      }
  return out;
}

/** The route, the use case it calls and that one's project, as far as the code says. */
async function throughOf(method: string, url: string): Promise<Passed[]> {
  const entry = endpointOf(entries(), method, url);
  const address = useApi.getState().address ?? "";
  const found = await useNetworkRequestLinker
    .getState()
    .linker?.handlerFor({ method, url: `${address}${(pathOf(url) ?? "/").replace(/\{\{[^}]+\}\}/g, "1")}` } as never)
    .catch(() => null);
  const of = (ref: NetworkSourceRef, role: string): Passed => ({
    path: ref.path,
    line: ref.line,
    role,
    label: `${fileName(ref.path)}:${ref.line + 1}`,
  });
  const hop = found?.hops?.[0];
  const route = hop?.route ?? entry;
  const text = route ? await readText(route.path) : null;
  const filters = (text && route ? filtersAt(text, route.line) : []).map((f): Passed => ({
    path: route!.path,
    line: f.line,
    role: tx("filter"),
    label: f.name,
    filter: true,
  }));
  if (hop) return [of(hop.route, tx("route")), ...(hop.useCase ? [...filters, of(hop.useCase, tx("handler"))] : [])];
  return entry
    ? [
        ...filters,
        { path: entry.path, line: entry.line, role: tx("handler"), label: `${fileName(entry.path)}:${entry.line + 1}` },
      ]
    : [];
}

/** The code that answers a request, as far as the project says. */
export const handlerOf = async (method: string, url: string): Promise<Passed | null> =>
  (await throughOf(method, url)).findLast((p) => !p.filter) ?? null;

/**
 * A stop in the handler, or on the line `at` names, set by `arm` right before the request goes
 * out: a step before it may use the same handler. A breakpoint of the user's on that line is put
 * back as it was.
 */
async function stopIn(
  through: Passed[],
  at?: { path: string; line: number } | null,
): Promise<{ arm: () => Promise<void>; restore: () => void }> {
  if (at) through.push({ ...at, role: tx("stop"), label: "" });
  const target = through.at(-1);
  let undo: (() => void) | null = null;
  if (!target) return { arm: () => Promise.resolve(), restore: () => {} };
  const { path } = target;
  const text = at ? null : await readText(path);
  const line = text ? firstStatement(text, target.line) : target.line;
  through[through.length - 1] = { ...target, line, label: `${fileName(path)}:${line + 1}` };
  const onPlaced = (back: () => void) => void (undo = back);
  return {
    arm: () => executeActionOrThrow("debug.stopOnce", { path, line, onPlaced }),
    restore: () => undo?.(),
  };
}

/** One request of its own, held in its handler. */
export async function debugAndSend(route: string): Promise<void> {
  const draft = useDrafts.getState().byRoute[route];
  if (!draft || draft.asks.length) return;
  const through = await throughOf(draft.entry.method, draft.entry.url);
  await startApi(true);
  const stop = await stopIn(through);
  await sendDraft(route, { before: stop.arm }).finally(stop.restore);
}

export async function debugFlowStep(
  path: string,
  at: number,
  place?: { path: string; line: number } | null,
): Promise<void> {
  const file =
    useApi.getState().flows.find((f) => f.path === path) ?? useApi.getState().files.find((f) => f.path === path);
  const step = file?.flow.steps[at];
  if (!file || !step) return;
  const through = await throughOf(step.method, step.url);
  await startApi(true);
  const stop = await stopIn(through, place);
  useDebugging.setState({ now: { path, title: file.title, step: at, through } });
  try {
    // The whole flow: the steps before give it its values, and the ones after wait.
    await runFlow(path, { before: { at, call: stop.arm } });
  } finally {
    useDebugging.setState({ now: null });
    stop.restore();
  }
}

/** Ends the run; an API held at the stop goes on, so it isn't left waiting. */
export function stopDebugging(path: string): void {
  stopRun(path);
  const session = debugSession();
  if (session?.paused) session.resume();
}

/** The same step once more, from the start of its flow. */
export async function debugAgain(): Promise<void> {
  const { now } = useDebugging.getState();
  if (!now) return;
  stopDebugging(now.path);
  while (useDebugging.getState().now) {
    // oxlint-disable-next-line no-await-in-loop -- the stopped run lets go first
    await new Promise((r) => setTimeout(r, 50));
  }
  await debugFlowStep(now.path, now.step);
}

export interface LogLine {
  time: string;
  text: string;
  sql: boolean;
  ms: number | null;
}

const DAY = 86_400_000;
/** A query's time is ms since midnight when a log line said it, since 1970 when the API did. */
const timeOf = (at: number) => (at < DAY ? new Date(at).toISOString().slice(11, 23) : clock(at));

/** The log and the queries of one request, in the order they happened. */
export function requestLog(trace: Trace | null): LogLine[] {
  if (!trace) return [];
  const log = readableLog(trace.lines ?? []).map((l): LogLine => ({ ...l, sql: false, ms: null }));
  const sql = trace.queries.map((q): LogLine => ({
    time: q.at === null ? "" : timeOf(q.at),
    text: sqlSummary(q),
    sql: true,
    ms: q.ms,
  }));
  return [...log, ...sql].toSorted((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : 0));
}
