import { expect, it } from "vitest";
import type { HttpStepResult } from "@/platform/ipc";
import { outcome, shortResult, stepRuns } from "./flowRun";
import { flowResult, lastResult, latestFor, type Run } from "./runs";

const P = "/f.http";
const steps = [{ method: "POST" }, { method: "GET" }, { method: "DELETE" }];
const result = (step: number, state: "passed" | "failed", status: number | null = 200) =>
  ({
    step,
    state,
    status,
    totalMs: 10,
    startMs: 0,
    checks: [],
    traceId: null,
    signIn: null,
  }) as unknown as HttpStepResult;

function run(
  id: string,
  requests: number[],
  results: (HttpStepResult | null)[],
  more: Partial<Run> = {},
  only: number | null = null,
): Run {
  return {
    info: {
      id,
      title: "",
      file: P,
      only,
      startedMs: 0,
      agent: null,
      steps: requests.map((r) => ({
        file: P,
        request: r,
        line: 0,
        name: null,
        method: steps[r]!.method,
        url: "/",
        profile: null,
        neededBy: null,
        title: null,
      })),
    },
    results,
    current: null,
    traces: [],
    done: true,
    passed: false,
    stopped: false,
    totalMs: 0,
    ...more,
  } as unknown as Run;
}

it("keeps the earlier steps' results when the flow is rerun from the middle", () => {
  const first = run("a", [0, 1, 2], [result(0, "passed"), result(1, "failed"), null]);
  const again = run("b", [1, 2], [result(0, "passed"), result(1, "passed")]);
  const list = stepRuns([again, first], P, steps);
  expect(list.map((s) => s?.run.info.id)).toEqual(["b", "b", "b"].with(0, "a"));
  expect(outcome(list)).toMatchObject({ state: "passed", passed: 3, totalMs: 30 });
});

it("says where it failed and that the rest didn't run", () => {
  const list = stepRuns([run("a", [0, 1, 2], [result(0, "passed"), result(1, "failed"), null])], P, steps);
  expect(list[2]).toBeNull();
  expect(outcome(list)).toMatchObject({ state: "failed", failedAt: 1, passed: 1 });
});

it("forgets a result whose request changed its method", () => {
  const list = stepRuns([run("a", [0, 1, 2], [result(0, "passed"), null, null])], P, [{ method: "PUT" }]);
  expect(list).toEqual([null]);
  expect(outcome(list)).toBeNull();
});

it("shows a running step as live", () => {
  const list = stepRuns(
    [run("a", [0, 1, 2], [result(0, "passed"), null, null], { done: false, current: 1 })],
    P,
    steps,
  );
  expect(list[1]).toMatchObject({ live: true });
  expect(outcome(list)!.state).toBe("running");
});

it("names what a step did", () => {
  const step = {
    method: "GET",
    url: "{{host}}/auth/refresh",
    passes: [],
    checks: [{ subject: "status", op: "is" as const, value: "401" }],
  };
  const of = (r: HttpStepResult) => ({ run: run("a", [0], [r]), step: 0, result: r, live: false });
  expect(shortResult(of(result(0, "failed", 200)), null, step)).toBe("200, not 401");
  expect(shortResult(of(result(0, "passed", 200)), null, { ...step, url: "{{host}}/auth/login", checks: [] })).toBe(
    "signed in",
  );
  const trace = {
    lines: [],
    queries: [],
    changes: [{ table: "Todo", kind: "added" as const, rows: 1 }],
    serverMs: null,
    endedAt: null,
  };
  expect(shortResult(of(result(0, "passed", 201)), trace, { ...step, checks: [] })).toContain("1 row added");
  expect(shortResult(of(result(0, "passed", 200)), { ...trace, changes: [] }, { ...step, checks: [] })).toBe(
    "read only",
  );
});

it("doesn't call a flow failed because the API was stopped", () => {
  const refused = { ...result(0, "failed", null), error: "tcp connect error: Connection refused" } as HttpStepResult;
  const stopped = run("a", [0, 1, 2], [refused, null, null]);
  expect(outcome(stepRuns([stopped], P, steps))).toMatchObject({ state: "unreached" });
  expect(flowResult(stopped)).toBeNull();
  // Stopped by the person: what it did before still stands.
  const cut = run("c", [0, 1, 2], [result(0, "passed"), null, null], { passed: false, stopped: true });
  expect(flowResult(cut)).toBeNull();
  const wrong = run("b", [0, 1, 2], [result(0, "passed"), result(1, "failed", 500), null]);
  expect(outcome(stepRuns([wrong], P, steps))).toMatchObject({ state: "failed", failedAt: 1 });
  expect(flowResult(wrong)).toMatchObject({ passed: false, failedAt: 2 });
});

it("numbers a failed step by its place in the flow, whichever step a rerun starts from", () => {
  const again = run("a", [0, 1, 2], [result(0, "passed"), result(1, "passed"), result(2, "failed", 200)]);
  // What the rerun needed first isn't a step of the flow.
  Object.assign(again.info.steps[0]!, { neededBy: "complete" });
  Object.assign(again.info.steps[1]!, { request: 3 });
  Object.assign(again.info.steps[2]!, { request: 4 });
  expect(flowResult(again)).toMatchObject({ passed: false, failedAt: 5 });
});

it("forgets what a flow did once it has other steps", () => {
  const done = flowResult(run("a", [0, 1, 2], [result(0, "passed"), result(1, "passed"), result(2, "passed")]))!;
  const file = (count: number) => ({ path: P, flow: { steps: Array.from({ length: count }) } });
  expect(lastResult({ [P]: done }, file(3))).toBe(done);
  expect(lastResult({ [P]: done }, file(4))).toBeUndefined();
  expect(lastResult({}, file(3))).toBeUndefined();
});

/** A run of `methods` whose steps ended with `statuses`; `needed` ones were sent for another. */
const ran = (id: string, only: number | null, list: [method: string, status: number, needed?: true][]) =>
  ({
    info: { id, only, steps: list.map(([method, , needed]) => ({ method, neededBy: needed ? "x" : null })) },
    results: list.map(([, status]) => ({ status })),
  }) as unknown as Run;
const shownFor = (runs: Run[], method: string) => {
  const found = latestFor(runs, (s) => s.method === method);
  return found && [found.run.info.id, found.step];
};

it("keeps showing the request someone sent when a flow runs after it", () => {
  const mine = ran("mine", 7, [
    ["POST", 201, true],
    ["GET", 200],
  ]);
  const flow = ran("flow", null, [
    ["GET", 200],
    ["GET", 401],
  ]);
  expect(shownFor([flow, mine], "GET")).toEqual(["mine", 1]);
  expect(shownFor([ran("newer", 7, [["GET", 500]]), flow, mine], "GET")).toEqual(["newer", 0]);
});

it("shows a request never sent by itself from what ran it, an answer before an expected error", () => {
  const flow = ran("flow", null, [
    ["GET", 200],
    ["GET", 401],
    ["PUT", 404],
  ]);
  const other = ran("other", 1, [
    ["POST", 201, true],
    ["GET", 200],
  ]);
  expect(shownFor([flow], "GET")).toEqual(["flow", 0]);
  expect(shownFor([flow], "PUT")).toEqual(["flow", 2]);
  expect(shownFor([flow, other], "POST")).toEqual(["other", 0]);
  expect(shownFor([flow], "DELETE")).toBeNull();
});
