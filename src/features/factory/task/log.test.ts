import { describe, expect, it } from "vitest";
import { resultsOf, runOf, stepsOf } from "./log";

describe("a recorded run", () => {
  it("is told apart from its output, also with a command over several lines", () => {
    const run = runOf("Command: a\nb\nCommit: 56d145ea\nResult: exit code 0\nTime: 8.7 s\n\nPASS x\n");
    expect(run).toEqual({
      command: "a\nb",
      commit: "56d145ea",
      result: "exit code 0",
      time: "8.7 s",
      output: "PASS x",
    });
    expect(runOf("just text")).toBeNull();
  });

  it("gives its results with what was measured, the failed ones first and repeats once", () => {
    const line = "PASS @1510 The score is 0 again (got 0)";
    expect(
      resultsOf(`${line}\nFAIL @1510 The old moths are gone (got 2)\n${line}\nRESULT PASS failures=0\nEXIT=0`),
    ).toEqual([
      { ok: false, text: "The old moths are gone", note: "2", times: 1 },
      { ok: true, text: "The score is 0 again", note: "0", times: 2 },
    ]);
    expect(
      resultsOf(
        "CHECK PASS @205 Lives stay value=3\nPASS The overlay shows it value=Best: 6\nPASS Three lives (value=3, want == 3.0)",
      ),
    ).toEqual([
      { ok: true, text: "Lives stay", note: "3", times: 1 },
      { ok: true, text: "The overlay shows it", note: "Best: 6", times: 1 },
      { ok: true, text: "Three lives", note: "3, want == 3.0", times: 1 },
    ]);
  });

  it("reads the results of common test runners, and none in plain talk", () => {
    const of = (output: string) => resultsOf(output).map((r) => [r.ok, r.text]);
    expect(of("test cart::total ... ok")).toEqual([[true, "test cart::total"]]);
    expect(of("not ok 2 - pays twice\nok 1 - pays once")).toEqual([
      [false, "pays twice"],
      [true, "pays once"],
    ]);
    expect(of("tests/test_a.py::test_b PASSED\n✓ adds")).toEqual([
      [true, "tests/test_a.py::test_b"],
      [true, "adds"],
    ]);
    expect(of("Everything looks fine\nok then\nPASSWORD reset")).toEqual([]);
  });

  it("puts each step of a command on its own line, not what is quoted or nested", () => {
    expect(stepsOf('A=$(x; y); echo "a; b" && z | grep "p|q"')).toBe('A=$(x; y);\necho "a; b" &&\nz | grep "p|q"');
  });
});
