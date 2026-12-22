import { describe, expect, it, vi } from "vitest";
import type { HttpExchange, HttpStepResult, HttpTrace, TaskDetail, TaskFlow } from "@/platform/ipc";
import { flowScenes } from "../sample/flows";
import {
  chosenFlow,
  coveredBy,
  flowCount,
  flowsFailed,
  logOf,
  mismatchOf,
  queriesIn,
  requestText,
  routeOf,
  rowsQuery,
  sqlText,
  stepViews,
  summaryOf,
  testClock,
  timeline,
  type FlowRunData,
} from "./flows";

vi.mock("./taskViews", () => ({ openTaskSubView: vi.fn() }));

const sample = (name: "Flow" | "FlowLight") => {
  const scene = flowScenes[name]!();
  const detail = scene.tasks![52]!;
  const flow = detail.flows![0]!;
  const { text, result, exchanges, traces } = scene.flowRuns![flow.run!.digest]!;
  const run: FlowRunData = {
    text,
    steps: result.run.steps,
    results: result.results,
    exchanges,
    traces,
    current: null,
    done: true,
  };
  return { detail, flow, run };
};
const failing = sample("Flow");
const passing = sample("FlowLight");
const words = { signIn: "Sign-in", api: "The API" };

describe("the flows of a task", () => {
  it("are counted by their steps, and say when one failed", () => {
    expect([flowCount(failing.detail), flowsFailed(failing.detail)]).toEqual(["3/6", true]);
    expect([flowCount(passing.detail), flowsFailed(passing.detail)]).toEqual(["6/6", false]);
    // A task recorded before flows were kept has none.
    const { flows: _, ...old } = failing.detail;
    expect(flowCount(old as TaskDetail)).toBeNull();
  });

  it("show the one that failed first, unless a link names another", () => {
    const other: TaskFlow = { ...passing.flow, file: "http/flows/book.http", path: null, checks: ["check-3"] };
    const flows = [other, failing.flow];
    expect(chosenFlow(flows, null)).toBe(failing.flow);
    expect(chosenFlow(flows, { path: other.file })).toBe(other);
    expect(chosenFlow(flows, { check: "check-3" })).toBe(other);
    expect(chosenFlow([], null)).toBeNull();
  });
});

describe("the steps", () => {
  it("say where the flow stopped, or how long it took", () => {
    expect(summaryOf(stepViews(failing.flow, failing.run, []))).toMatchObject({ state: "failed", failedAt: 4 });
    expect(summaryOf(stepViews(passing.flow, passing.run, []))).toEqual({
      state: "passed",
      failedAt: null,
      passed: 6,
      ms: 181,
    });
  });

  it("take what a newer run says, and keep the rest", () => {
    // From step 4 on: the ones before it are not in the run.
    const { steps: sent, results } = passing.run;
    const live: FlowRunData = { ...passing.run, steps: sent.slice(3), results: results.slice(3) };
    const steps = stepViews(failing.flow, failing.run, [live]);
    expect(steps.map((s) => s.state)).toEqual(Array.from({ length: 6 }, () => "passed"));
    expect([steps[0]!.run, steps[3]!.run, steps[3]!.at]).toEqual([failing.run, live, 0]);
  });

  it("follow a run that is under way", () => {
    const results = passing.run.results.map((r, i) => (i < 1 ? r : null));
    const steps = stepViews(failing.flow, failing.run, [{ ...passing.run, results, current: 1, done: false }]);
    expect(steps.slice(0, 3).map((s) => s.state)).toEqual(["passed", "running", "notRun"]);
    expect(summaryOf(steps).state).toBe("running");
  });

  it("fail with the request they need", () => {
    const [need, own] = [failing.run.steps[0]!, failing.run.steps[1]!];
    const failed = failing.run.results[3]!;
    const live: FlowRunData = {
      ...failing.run,
      steps: [{ ...need, request: 9, neededBy: "order" }, own],
      results: [failed, { ...failed, state: "skipped" }],
    };
    expect(stepViews(failing.flow, null, [live])[1]).toMatchObject({ state: "failed", at: 0, run: live });
  });

  it("cover each endpoint as often as they ask it", () => {
    expect(coveredBy(failing.flow.steps)).toEqual([
      { method: "POST", path: "/orders", steps: 3 },
      { method: "POST", path: "/sessions", steps: 1 },
      { method: "GET", path: "/orders/latest", steps: 1 },
      { method: "DELETE", path: "/orders/{orderId}", steps: 1 },
    ]);
    expect(routeOf("http://localhost:5080/a/b?c=1")).toBe("/a/b");
    expect(routeOf("{{host}}")).toBe("/");
  });
});

describe("one step", () => {
  const step = 3;
  const result = failing.run.results[step]!;
  const exchange = failing.run.exchanges[step]!;
  const trace = failing.run.traces[step]!;

  it("shows its request as written, without its checks", () => {
    const text = requestText(failing.run.text!, failing.flow.steps[step]!.line);
    expect(text.split("\n")[0]).toBe("POST {{host}}/orders");
    expect(text).toContain("X-Test-Clock: 22:00");
    expect(text).toMatch(/"count": 2 \}\] \}$/);
    expect(testClock(exchange)).toBe("22:00");
  });

  it("says what was expected and what came", () => {
    expect(mismatchOf(result, exchange)).toEqual({ expected: "409", actual: "201 Created" });
    expect(mismatchOf(passing.run.results[0]!, null)).toBeNull();
    const only = (name: string, message: string | null): HttpStepResult => ({
      ...result,
      checks: [{ name, passed: false, message }],
    });
    expect(mismatchOf(only("Status is 409", null), exchange)).toEqual({ expected: "409", actual: "201 Created" });
    expect(mismatchOf(only('state is "refused"', null), exchange)).toEqual({
      expected: '"refused"',
      actual: '"placed"',
    });
    expect(mismatchOf(only('items[0].dish is "x"', null), exchange)?.actual).toBe("undefined");
    expect(mismatchOf(only("It is polite", "it was not"), exchange as HttpExchange)).toEqual({
      expected: "It is polite",
      actual: "it was not",
    });
  });

  it("asks for the rows its last write touched", () => {
    const queries = queriesIn(trace);
    expect(queries.map((q) => q.verb)).toEqual(["SELECT", "INSERT"]);
    expect(rowsQuery(queries)).toBe("select *\nfrom orders\nwhere shop_id = '7';");
    expect(sqlText(queries)).toContain("'2026-12-22 22:00:00'");
  });

  it("asks for them by the write's own condition, else by its last read", () => {
    const ran = (text: string, values: [string, string][] = []) =>
      rowsQuery(queriesIn({ watching: true, entries: [{ ...trace.entries[2]!, kind: "sql", text, values }] }));
    expect(ran("UPDATE orders SET state = 'x' WHERE id = $1 RETURNING id", [["$1", "5"]])).toBe(
      "select *\nfrom orders\nwhere id = '5';",
    );
    expect(ran("DELETE FROM app.orders WHERE id = 5")).toBe("select *\nfrom app.orders\nwhere id = 5;");
    expect(ran("INSERT INTO logs (text) VALUES ('a, b')")).toBe("select *\nfrom logs;");
    expect(ran("SELECT id FROM orders WHERE id = 5")).toMatch(/^select id\s+from orders\s+where id = 5;$/i);
    expect(rowsQuery([])).toBeNull();
  });

  it("says where the time went", () => {
    const bars = timeline(result, trace, words);
    expect(bars.map((b) => [b.name, b.kind])).toEqual([
      ["POST /orders", "code"],
      ["select shops", "sql"],
      ["insert orders", "sql"],
    ]);
    for (const b of bars) expect(b.from + b.size).toBeLessThanOrEqual(1.001);
    // An API without the hook still took its time.
    expect(timeline(result, null, words)).toEqual([{ name: "The API", kind: "code", from: 0, size: 1, ms: 58 }]);
  });

  it("shows the API's own log lines, not its framework's", () => {
    const noise = {
      ...trace.entries[0]!,
      level: "Information",
      category: "Microsoft.AspNetCore.Hosting.Diagnostics",
      text: "Request starting",
    };
    const log = logOf({ ...trace, entries: [noise, ...trace.entries] } satisfies HttpTrace);
    expect(log.map((l) => [l.level, l.text])).toEqual([
      ["INFO", "Placing an order for shop 7 (Trattoria Nove, closes 22:00)"],
      ["WARN", "Order 4183 placed at closing time"],
    ]);
  });
});
