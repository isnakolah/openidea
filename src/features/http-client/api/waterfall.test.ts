import { describe, expect, it } from "vitest";
import type { HttpStepResult } from "@/platform/ipc";
import { queriesFrom } from "@/platform/serverLog";
import { newRun, type Run } from "./runs";
import type { Trace } from "./trace";
import { asText, bars, details, signInMs, startStep, ticks } from "./waterfall";

const STARTED = new Date(2026, 11, 16, 12, 0, 0).getTime();

const result = (r: Partial<HttpStepResult>): HttpStepResult =>
  ({
    step: 0,
    state: "passed",
    exchange: null,
    startMs: 0,
    totalMs: 0,
    ttfbMs: null,
    status: 200,
    statusText: "OK",
    size: 0,
    error: null,
    checks: [],
    scriptError: null,
    uses: [],
    saved: [],
    traceId: null,
    signIn: null,
    resent: false,
    tried: 1,
    unnoticed: [],
    ...r,
  }) as HttpStepResult;

function run(results: (HttpStepResult | null)[]): Run {
  const made = newRun({
    id: "r",
    title: "Complete a todo",
    file: "/f.http",
    only: null,
    startedMs: STARTED,
    agent: null,
    steps: results.map((_, i) => ({
      file: "/f.http",
      request: i,
      line: 0,
      name: `Step ${i + 1}`,
      method: "GET",
      url: "/todos",
      profile: null,
      neededBy: null,
      title: null,
    })),
  } as Run["info"]);
  return {
    ...made,
    results,
    done: true,
    totalMs: Math.max(...results.map((r) => (r?.startMs ?? 0) + (r?.totalMs ?? 0))),
  };
}

const trace = (t: Partial<Trace>): Trace => ({
  lines: [],
  queries: [],
  changes: [],
  serverMs: null,
  endedAt: null,
  ...t,
});

describe("bars", () => {
  it("splits a request into the API's code and its queries, in order and without gaps", () => {
    const r = run([result({ startMs: 10, totalMs: 40, traceId: "a" })]);
    const t = trace({
      endedAt: STARTED + 48,
      serverMs: 34,
      queries: queriesFrom("SELECT 1 FROM Todo", 10, STARTED + 35, {}),
    });
    const [bar] = bars(r, () => t);
    expect(bar!.spans).toEqual([
      { kind: "api", from: 10, to: 25 },
      { kind: "sql", from: 25, to: 35 },
      { kind: "api", from: 35, to: 50 },
    ]);
  });

  it("shows a sign-in before the request that needed it", () => {
    const r = run([result({ startMs: 0, totalMs: 130, signIn: { profile: "Member", action: "signedIn", ms: 112 } })]);
    expect(bars(r, () => null)[0]!.spans).toEqual([
      { kind: "signIn", from: 0, to: 112 },
      { kind: "api", from: 112, to: 130 },
    ]);
    expect(signInMs(r)).toBe(112);
  });

  it("never draws outside the request, whatever the API's clock says", () => {
    const r = run([result({ startMs: 5, totalMs: 20, traceId: "a" })]);
    const t = trace({
      endedAt: STARTED + 400,
      serverMs: 900,
      queries: queriesFrom("SELECT 1 FROM A", 300, STARTED + 390, {}),
    });
    for (const s of bars(r, () => t)[0]!.spans) {
      expect(s.from).toBeGreaterThanOrEqual(5);
      expect(s.to).toBeLessThanOrEqual(25);
    }
  });

  it("leaves queries out of the bar when the log's clock can't be this machine's", () => {
    const r = run([result({ startMs: 0, totalMs: 20, traceId: "a" })]);
    const other = trace({
      queries: [{ ms: 4, sql: "SELECT 1", values: null, verb: "SELECT", tables: ["A"], at: 9 * 3_600_000 }],
    });
    expect(bars(r, () => other)[0]!.spans).toEqual([{ kind: "api", from: 0, to: 20 }]);
    expect(details(r, 0, other, "Handler")).toMatchObject([{ kind: "sql", ms: 4, at: null }]);
  });

  it("has no bar for a request that wasn't sent", () => {
    expect(bars(run([result({ status: null, state: "failed", totalMs: 3 }), null]), () => null)).toEqual([]);
  });
});

it("lists the handler and each query of a request", () => {
  const r = run([result({ startMs: 0, totalMs: 22, traceId: "a" })]);
  const t = trace({
    endedAt: STARTED + 20,
    serverMs: 17,
    queries: queriesFrom("INSERT INTO Token (Id) VALUES (1)", 3, STARTED + 15, {}),
  });
  expect(details(r, 0, t, "RefreshAccessTokenCommand")).toEqual([
    { label: "RefreshAccessTokenCommand", kind: "api", ms: 17, at: { from: 3, to: 20 } },
    { label: "INSERT INTO Token (Id)", kind: "sql", ms: 3, at: { from: 12, to: 15 }, query: 0 },
  ]);
});

it("marks the axis with round numbers up to the end", () => {
  expect(ticks(197)).toEqual([0, 50, 100, 150, 200]);
  expect(ticks(3.2)).toEqual([0, 1, 2, 3, 4]);
  expect(ticks(0)).toEqual([0]);
});

it("starts at the request that failed and reads as text", () => {
  const r = run([
    result({ totalMs: 5 }),
    result({ step: 1, state: "failed", status: 500, startMs: 5, totalMs: 10 }),
    null,
  ]);
  expect(startStep(r)).toBe(1);
  expect(asText(r, () => null)).toBe(
    [
      "Complete a todo: 15 ms",
      "1. Step 1: passed, 200, from 0 ms, 5 ms",
      "2. Step 2: failed, 500, from 5 ms, 10 ms",
      "3. Step 3: not run",
    ].join("\n"),
  );
});
