import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, type HttpTraceEntry } from "@/platform/ipc";
import { useNetworkRequestLinker } from "@/workbench/contributions";
import { readableLog } from "@/platform/serverLog";
import { inLoop } from "./results";
import { traceFrom, traceFromHook, traceOf, useTraces } from "./trace";

const entry = (e: Partial<HttpTraceEntry> & Pick<HttpTraceEntry, "kind">): HttpTraceEntry => ({
  at: 0,
  ms: null,
  text: null,
  file: null,
  line: null,
  level: null,
  category: null,
  error: null,
  status: null,
  values: [],
  ...e,
});

describe("what an API reports about a request", () => {
  const trace = traceFromHook({
    watching: true,
    entries: [
      entry({
        kind: "log",
        level: "Information",
        category: "Microsoft.AspNetCore.Hosting.Diagnostics",
        text: "Request starting",
      }),
      entry({ kind: "log", level: "Information", category: "Todos", text: "Completing 4" }),
      entry({
        kind: "sql",
        at: 1000,
        ms: 3.2,
        text: 'UPDATE "Todo" SET "Done" = @p0;\nSELECT "Id" FROM "Todo"',
        file: "/p/Todo.cs",
        line: 12,
      }),
      entry({
        kind: "log",
        level: "Error",
        text: "It broke",
        error: "System.Exception: no\n   at Todo.Run() in /p/Todo.cs:line 3",
      }),
      entry({ kind: "request", at: 1010, ms: 41, status: 500 }),
    ],
  })!;

  it("has the queries with the line that ran them", () => {
    expect(trace.queries.map((q) => [q.verb, q.ms, q.source?.line])).toEqual([
      ["UPDATE", 3.2, 11],
      ["SELECT", null, 11],
    ]);
    expect(trace.changes).toEqual([{ table: "Todo", kind: "updated", rows: 1 }]);
  });

  it("keeps the app's log and leaves out the framework's routine lines", () => {
    const log = readableLog(trace.lines!).map((l) => l.text);
    expect(log.slice(0, 2)).toEqual(["Completing 4", "It broke"]);
    expect(log.join()).not.toContain("Request starting");
  });

  it("knows the API's own time and end", () => {
    expect(trace).toMatchObject({ serverMs: 41, endedAt: 1010 });
  });

  it("is nothing when no API of the project reports", () => {
    expect(traceFromHook({ watching: false, entries: [] })).toBeNull();
  });
});

it("still reads a console that names its requests", () => {
  const trace = traceFrom(["info: 12:00:00 Request finished HTTP/1.1 GET /x - 200 - 12.5ms"]);
  expect(trace).toMatchObject({ serverMs: 12.5, endedAt: null, queries: [] });
  expect(traceFrom(null).lines).toBeNull();
});

it("finds the loop around a query, also through a nested block", () => {
  const code = [
    "foreach (var u in users)",
    "{",
    "    if (u.Active)",
    "    {",
    "        await db.Roles.ToListAsync();",
    "    }",
    "}",
    "await db.Users.ToListAsync();",
  ];
  expect(inLoop(code, 4)).toBe(true);
  expect(inLoop(code, 7)).toBe(false);
});

describe("reading a request's record", () => {
  const real = commands.httpTrace;
  afterEach(() => {
    commands.httpTrace = real;
    useNetworkRequestLinker.setState({ linker: null });
    useTraces.setState({ byId: {} });
    vi.useRealTimers();
  });
  const read = async (id: string, answers: HttpTraceEntry[][], log: string[] | null = null) => {
    vi.useFakeTimers();
    let asked = 0;
    commands.httpTrace = () =>
      Promise.resolve({
        status: "ok" as const,
        data: { watching: true, entries: answers[Math.min(asked++, answers.length - 1)]! },
      });
    useNetworkRequestLinker.setState({ linker: { serverLogFor: () => Promise.resolve(log) } as never });
    const trace = traceOf(id);
    await vi.advanceTimersByTimeAsync(5000);
    return trace;
  };

  it("doesn't take an earlier run's record for this API's", async () => {
    // Started elsewhere: the file of the last run is still there, with nothing about this request.
    expect((await read("a", [[]]))!.lines).toBeNull();
  });
  it("waits for a record that comes a moment later", async () => {
    const end = entry({ kind: "request", at: 5, ms: 4, status: 200 });
    expect(await read("b", [[], [], [end]])).toMatchObject({ lines: [], serverMs: 4 });
  });
  it("reads the console when the API has no hook", async () => {
    expect((await read("c", [[]], ["12:00:00.100 Reading todo c"]))!.lines).toHaveLength(1);
  });
});
