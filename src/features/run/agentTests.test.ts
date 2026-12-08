import { describe, expect, it } from "vitest";
import { TestResults } from "./testing/results";
import { MAX_TESTS, agentTestRun } from "./agentTests";

const run = { runId: 7, configuration: "vitest", live: false, stopped: false, exitCode: 1 };

describe("agentTestRun", () => {
  it("lists failed tests first with their message and location", () => {
    const tests = new TestResults();
    tests.apply([
      { type: "result", path: ["src/a.test.ts", "adds"], status: "passed", durationMs: 3 },
      { type: "result", path: ["src/a.test.ts", "parses", "dates"], status: "failed" },
      { type: "output", path: ["src/a.test.ts", "parses", "dates"], line: "printed first" },
      { type: "output", path: ["src/a.test.ts", "parses", "dates"], line: "expected 1 to be 2", failure: true },
      {
        type: "location",
        path: ["src/a.test.ts", "parses", "dates"],
        location: { path: "src/a.test.ts", line: 12, resolve: "path" },
      },
      { type: "result", path: ["src/a.test.ts", "skips"], status: "skipped" },
    ]);
    tests.finish(1);
    const out = agentTestRun(tests, run);
    expect(out.status).toBe("failed");
    expect(out.finished).toBe(true);
    expect(out.counts).toMatchObject({ passed: 1, failed: 1, skipped: 1, total: 3 });
    expect(out.tests.map((t) => t.status)).toEqual(["failed", "skipped", "passed"]);
    expect(out.tests[0]).toEqual({
      suite: "src/a.test.ts › parses",
      test: "dates",
      status: "failed",
      message: "expected 1 to be 2",
      location: { file: "src/a.test.ts", line: 12 },
    });
    expect(out.omitted).toBeUndefined();
  });

  it("caps the list and counts what it left out", () => {
    const tests = new TestResults();
    tests.apply(
      Array.from({ length: MAX_TESTS + 20 }, (_, i) => ({
        type: "result" as const,
        path: ["suite", `t${i}`],
        status: "passed" as const,
      })),
    );
    tests.finish(0);
    const out = agentTestRun(tests, { ...run, exitCode: 0 });
    expect(out.status).toBe("passed");
    expect(out.tests).toHaveLength(MAX_TESTS);
    expect(out.omitted).toBe(20);
  });

  it("tells a run that still runs, and one that ran no test", () => {
    const tests = new TestResults();
    tests.apply([{ type: "start", path: ["suite", "slow"] }]);
    expect(agentTestRun(tests, { ...run, live: true })).toMatchObject({ status: "running", finished: false });
    expect(agentTestRun(new TestResults(), { ...run, exitCode: 0 }).status).toBe("noTests");
    expect(agentTestRun(new TestResults(), run).status).toBe("failed");
  });
});
