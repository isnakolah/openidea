import { describe, expect, it } from "vitest";
import { readRecorded, recordedTestReader } from "./recordedTests";

const VITEST = ` RUN  v5.0.5 /p

 ✓ src/orders/menu.test.ts (1 test) 2ms
 ❯ src/orders/place.test.ts (2 tests | 1 failed) 7ms
   ✓ accepts an order when open 3ms
   × refuses an order at closing time 4ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/orders/place.test.ts > refuses an order at closing time
AssertionError: expected undefined to be 'Shop is closed' // Object.is equality

- Expected:
"Shop is closed"

+ Received:
undefined

 ❯ src/orders/place.test.ts:14:25

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed | 1 passed (2)
      Tests  1 failed | 2 passed (3)
   Duration  184ms (transform 57ms)
`;

describe("a recorded test run", () => {
  it("has the tree, the counts and the failure the Run tool window would show", () => {
    const run = readRecorded("cd web && npx vitest run", VITEST, 1);
    expect(run).toMatchObject({ passed: 2, failed: 1, skipped: 0, durationMs: 184 });
    const file = run.tests.find((t) => t.name === "src/orders/place.test.ts")!;
    expect(file.status).toBe("failed");
    const failed = file.children.find((t) => t.status === "failed")!;
    expect(failed.name).toBe("refuses an order at closing time");
    expect(failed.comparison).toMatchObject({ expected: expect.stringContaining("Shop is closed") });
    expect(failed.location).toMatchObject({ path: "src/orders/place.test.ts", line: 14, resolve: "path" });
  });

  it("reads a Rust run whose command names no runner by its output", () => {
    const run = readRecorded(
      "make test",
      [
        "running 2 tests",
        "test orders::accepts ... ok",
        "test orders::refuses ... FAILED",
        "",
        "test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s",
      ].join("\n"),
      101,
    );
    expect([run.passed, run.failed]).toEqual([1, 1]);
  });

  it("has no tests for a run that printed none", () => {
    expect(readRecorded("npm run build", "done\n", 0).tests).toEqual([]);
  });

  it("finds the files a line of the stack names", () => {
    const line = "    at place (src/orders/place.ts:31:9)";
    const [link] = recordedTestReader.links(line);
    expect(link!.location).toMatchObject({ path: "src/orders/place.ts", line: 31 });
    expect(line.slice(link!.start, link!.end)).toContain("src/orders/place.ts");
  });
});
