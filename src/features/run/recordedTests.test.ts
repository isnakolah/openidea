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

const DOTNET = `  Determining projects to restore...
Test run for /p/bin/Acme.Tests.dll (.NETCoreApp,Version=v10.0)

  Passed Acme.Orders.Tests.OrderServiceShould.Accepts_an_order_when_open [12 ms]
  Passed Acme.Orders.Tests.OrderServiceShould.Adds(count: 2, dish: "a.b") [< 1 ms]
  Failed Acme.Orders.Tests.OrderServiceShould.Refuses_an_order_at_closing_time [4 ms]
  Error Message:
   Assert.Equal() Failure: Values differ
Expected: "Shop is closed"
Actual:   null
  Stack Trace:
     at Acme.Tests.Check.Reason(String reason) in /p/tests/Check.cs:line 8
   at Acme.Orders.Tests.OrderServiceShould.Refuses_an_order_at_closing_time() in /p/tests/Orders/OrderServiceShould.cs:line 103
   at System.RuntimeMethodHandle.InvokeMethod(Object target)
  Skipped Acme.Shops.Tests.ShopShould.Keeps_its_name [1 ms]

Test Run Failed.
Total tests: 4
     Passed: 2
     Failed: 1
    Skipped: 1
 Total time: 4.2031 Seconds
`;

describe("a recorded test run", () => {
  it("reads what dotnet test prints: classes, times, the values and the line of the test", () => {
    const run = readRecorded('dotnet test --logger "console;verbosity=normal"', DOTNET, 1);
    expect(run).toMatchObject({ passed: 2, failed: 1, skipped: 1, durationMs: 4203.1 });
    expect(run.tests.map((t) => [t.name, t.status])).toEqual([
      ["Acme.Orders.Tests.OrderServiceShould", "failed"],
      ["Acme.Shops.Tests.ShopShould", "skipped"],
    ]);
    const [opened, added, failed] = run.tests[0]!.children;
    expect(opened).toMatchObject({ name: "Accepts_an_order_when_open", status: "passed", durationMs: 12 });
    expect(added!.children[0]!.name).toBe('Adds(count: 2, dish: "a.b")');
    expect(failed!.comparison).toEqual({ expected: '"Shop is closed"', actual: "null" });
    expect(failed!.location).toMatchObject({ path: "/p/tests/Orders/OrderServiceShould.cs", line: 103 });
    expect(failed!.output[0]).toContain("Values differ");
  });

  it("counts what a short dotnet test does not name", () => {
    const short = DOTNET.replace(/^ {2}Passed .*\n/gm, "");
    expect(readRecorded("dotnet test", short, 1)).toMatchObject({ passed: 2, failed: 1 });
  });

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
