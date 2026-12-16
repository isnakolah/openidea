/**
 * What a request did in the server: its log, SQL and writes, found by the trace id it was sent
 * with. A .NET, Java, Node or Python API started from the IDE reports them itself (`crates/ide-host/src/api_trace.rs`);
 * any other is read from the console of the run that served it.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { call, commands, type HttpTrace } from "@/platform/ipc";
import {
  changesOf,
  queriesOf,
  queriesFrom,
  requestFinishedMs,
  type SqlQuery,
  type TableChange,
} from "@/platform/serverLog";
import { ipcPath } from "@/platform/paths";
import { runOutput, useNetworkRequestLinker } from "@/workbench/contributions";

export interface Trace {
  /** Null when no console prints trace ids: the API was started elsewhere, or doesn't log them. */
  lines: readonly string[] | null;
  queries: readonly SqlQuery[];
  changes: readonly TableChange[];
  serverMs: number | null;
  /** When the request ended in the API, ms since 1970; the queries' `at` count from there too. */
  endedAt: number | null;
}

export const useTraces = create<{ byId: Readonly<Record<string, Trace>> }>(() => ({ byId: {} }));

/** A console prints a request's last lines a moment after its answer. */
const DELAYS = [60, 400, 1500];
const MAX = 200;
const reading = new Set<string>();

const TRACE_ID = /\b[0-9a-f]{32}\b/i;

async function linesOf(id: string): Promise<string[] | null> {
  const linker = useNetworkRequestLinker.getState().linker;
  if (linker) return linker.serverLogFor(id);
  const lines = runOutput()?.linesMatching;
  if (!lines) return null;
  const found = lines((line) => line.toLowerCase().includes(id.toLowerCase()));
  if (found.length) return found;
  return lines((line) => TRACE_ID.test(line), 1).length ? [] : null;
}

export function traceFrom(lines: readonly string[] | null): Trace {
  const queries = queriesOf(lines ?? []);
  return { lines, queries, changes: changesOf(queries), serverMs: requestFinishedMs(lines ?? []), endedAt: null };
}

const LEVELS: Readonly<Record<string, string>> = {
  Trace: "VRB",
  Debug: "DBG",
  Information: "INF",
  Warning: "WRN",
  Error: "ERR",
  Critical: "FTL",
};
/** The framework's own "Executing endpoint…" lines say nothing the request doesn't. */
const NOISE = /^Microsoft\.AspNetCore\.(?:Hosting\.Diagnostics|Routing|Mvc\.Infrastructure|Http\.Result)/;

export const clock = (at: number) => {
  const d = new Date(at);
  const two = (n: number, size = 2) => String(n).padStart(size, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
};

/** The same from what the API's hook reported; null when no API of the project has it. */
export function traceFromHook(found: HttpTrace): Trace | null {
  if (!found.watching) return null;
  const queries = found.entries.flatMap((e) =>
    e.kind === "sql" && e.text
      ? queriesFrom(e.text, e.ms, e.at ?? 0, {
          error: e.error,
          values: e.values,
          source: e.file ? { path: ipcPath(e.file), line: (e.line ?? 1) - 1 } : null,
        })
      : [],
  );
  const lines = found.entries.flatMap((e) =>
    e.kind === "log" && !(e.level === "Information" && NOISE.test(e.category ?? ""))
      ? [
          `${clock(e.at ?? 0)} [${LEVELS[e.level ?? ""] ?? "INF"}] ${e.text ?? ""}`,
          ...(e.error ? e.error.split("\n").map((l) => l.trimEnd()) : []),
        ]
      : [],
  );
  const ended = found.entries.findLast((e) => e.kind === "request");
  return { lines, queries, changes: changesOf(queries), serverMs: ended?.ms ?? null, endedAt: ended?.at ?? null };
}

export function readTrace(id: string): void {
  if (reading.has(id)) return;
  reading.add(id);
  void (async () => {
    let size = -1;
    for (const [i, delay] of DELAYS.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- the console fills in over time
      await new Promise((r) => setTimeout(r, delay));
      // oxlint-disable-next-line no-await-in-loop
      const hooked = await call(commands.httpTrace(id)).then(traceFromHook, () => null);
      // An API without the hook may run beside one that has it: no entries falls back to the log.
      const own = hooked && (hooked.endedAt !== null || hooked.queries.length || hooked.lines?.length) ? hooked : null;
      // oxlint-disable-next-line no-await-in-loop
      const logged = own ? null : await linesOf(id).catch(() => null);
      // A hook writes down every request it sees: none of this one by now, and the API isn't the one with the hook.
      const waiting = hooked && !logged?.length && i < DELAYS.length - 1;
      if (!own && waiting) continue;
      const trace = own ?? traceFrom(logged);
      const now = (trace.lines?.length ?? -1) + trace.queries.length;
      if (now === size && size >= 0) break;
      size = now;
      useTraces.setState((s) => ({
        byId: { ...Object.fromEntries(Object.entries(s.byId).slice(-MAX)), [id]: trace },
      }));
      if (trace.lines === null || trace.endedAt !== null) break;
    }
    reading.delete(id);
  })();
}

/** The trace once its log was read; asks for it when an older request is opened. */
export function useTrace(id: string | null | undefined): Trace | null {
  const trace = useTraces((s) => (id ? s.byId[id] : undefined));
  useEffect(() => {
    if (id && !useTraces.getState().byId[id]) readTrace(id);
  }, [id]);
  return trace ?? null;
}

/** Resolves once the trace was read (Claude's tools answer with it). */
export async function traceOf(id: string | null): Promise<Trace | null> {
  if (!id) return null;
  readTrace(id);
  for (let i = 0; i < 30 && reading.has(id); i++) {
    // oxlint-disable-next-line no-await-in-loop -- waits for the reader above
    await new Promise((r) => setTimeout(r, 80));
  }
  return useTraces.getState().byId[id] ?? null;
}

/** Follows a request that is still open, such as one held at a breakpoint. */
export function useOpenTrace(id: string | null): Trace | null {
  useEffect(() => {
    if (!id) return;
    const look = () =>
      void call(commands.httpTrace(id)).then(
        (found) => {
          const trace = found && traceFromHook(found);
          if (trace) useTraces.setState((s) => ({ byId: { ...s.byId, [id]: trace } }));
        },
        () => undefined,
      );
    look();
    const timer = setInterval(look, 800);
    return () => clearInterval(timer);
  }, [id]);
  return useTraces((s) => (id ? (s.byId[id] ?? null) : null));
}

export function forgetTraces(): void {
  useTraces.setState({ byId: {} });
}

export const sqlMs = (queries: readonly SqlQuery[]) => queries.reduce((sum, q) => sum + (q.ms ?? 0), 0);
