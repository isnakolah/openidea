import { describe, expect, it } from "vitest";
import { recordedTestReader as reader } from "@/features/run/recordedTests";
import type { FactorySnapshot, TaskCheck, TaskDetail } from "@/platform/ipc";
import type { RecordedTest } from "@/workbench/contributions";
import { orderPatch } from "../sample/changes";
import { lateOrders, orderRun, WORKTREE } from "../sample/checks";
import { tester1 } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { proof } from "../sample/task-parts";
import {
  addedTests,
  canRunAgain,
  countOf,
  failedRow,
  filesOf,
  firstRow,
  leafRows,
  messageOf,
  pathsOf,
  placeOf,
  readRun,
  rowForCheck,
  rowsOf,
  runsOf,
  tallyOf,
  testsNamed,
  whoIn,
  windowOf,
  type ReadRun,
  type Row,
  type TestRow,
} from "./checksModel";
import { parsePatch } from "./patch";

const read = (text = orderRun(true), digest = "orders-run"): ReadonlyMap<string, ReadRun> =>
  new Map([[digest, readRun(proof(digest, "log", "dotnet test"), text, reader)!]]);
const nameOf = (row: Row) => (row.kind === "more" ? `${row.count} more ${row.of}` : row.name);
const leaf = (path: string[]): RecordedTest => ({
  id: path.join("/"),
  name: path.at(-1)!,
  path,
  status: "passed",
  children: [],
  output: [],
  comparison: null,
  location: null,
});
const log = (lines: string, command = "pnpm vitest run") =>
  `Command: ${command}\nCommit: 1\nResult: exit code 1\nTime: 1.0 s\n\n${lines}`;
/** The sample with these checks instead. */
const withChecks = (...checks: Partial<TaskCheck>[]): TaskDetail => {
  const detail = lateOrders();
  return { ...detail, checks: checks.map((c, i) => ({ ...detail.checks[1]!, id: `c${i}`, note: null, ...c })) };
};

const VITEST = ` ❯ src/place.test.ts (2 tests | 1 failed) 7ms
   ✓ refuses after closing 3ms
   × refuses at closing 4ms
 ✓ src/menu.test.ts (1 test) 2ms
   ✓ lists dishes 2ms
`;

describe("the rows of the checks", () => {
  it("are the classes of the run, the one that failed first, what is about the task before the rest", () => {
    const rows = rowsOf(lateOrders(), read(), { added: addedTests(parsePatch(orderPatch)) });
    expect(rows.map(nameOf)).toEqual([
      "OrderServiceShould",
      "ShopShould",
      "MenuServiceShould",
      "BookingServiceShould",
      "CheckoutShould",
      "28 more classes",
    ]);
    expect(rows[0]!.children.map(nameOf)).toEqual([
      "Accepts_an_order_when_open",
      "Refuses_an_order_after_closing",
      "Refuses_an_order_at_closing_time",
      "Refuses_an_order_when_away",
      "10 more tests",
    ]);
    expect(leafRows(rows[0]!).map((r) => r.added)).toEqual([false, true, true, ...Array(11).fill(false)]);
    expect(countOf([rows[0]!])).toEqual({ passed: 13, failed: 1, total: 14 });
    expect(countOf([rows[5]!])).toEqual({ passed: 218, failed: 0, total: 218 });
    expect(countOf(rows)).toEqual({ passed: 311, failed: 1, total: 312 });
  });

  it("says of each test which check it proves, and starts at the one that failed", () => {
    const rows = rowsOf(lateOrders(), read());
    const failed = firstRow(rows) as TestRow;
    expect(failed.name).toBe("Refuses_an_order_at_closing_time");
    expect(failed.checks.map((c) => c.text)).toEqual(["An order at closing time exactly is refused"]);
    expect(rowForCheck(rows, "check-2")).toBe(failed);
    // One that has not run on its own is still the check of its test.
    expect(nameOf(rowForCheck(rows, "check-3")!)).toBe("Accepts_an_order_when_open");
  });

  it("leaves out what passed when that is not wanted", () => {
    const rows = rowsOf(lateOrders(), read(), { passed: false });
    expect(rows.map(nameOf)).toEqual(["OrderServiceShould"]);
    expect(rows[0]!.children.map(nameOf)).toEqual(["Refuses_an_order_at_closing_time"]);
    expect(rowsOf(lateOrders(false), read(orderRun(false)), { passed: false })).toEqual([]);
  });

  it("never has a group say something else than the tests in it", () => {
    // The failed test was tried again on its own; the older run of all still has it as failed.
    const alone = " ✓ src/place.test.ts (1 test) 5ms\n   ✓ refuses at closing 5ms\n";
    const all = proof("all", "log", "all");
    const again = proof("again", "log", "again");
    const runs = new Map([...read(log(VITEST), "all"), ...read(log(alone), "again")]);
    const detail = withChecks({ state: "passed", test: "src/place.test.ts › refuses at closing", proof: [all, again] });
    const rows = rowsOf(detail, runs);
    const visit = (row: Row) => {
      if (row.kind === "test" && row.children.length) expect(row.status).toBe(failedRow([row]) ? "failed" : "passed");
      row.children.forEach(visit);
    };
    rows.forEach(visit);
    expect(rows.map((r) => r.kind === "test" && [r.name, r.status])).toEqual([
      ["src/place.test.ts", "passed"],
      ["src/menu.test.ts", "passed"],
    ]);
    expect(countOf(rows)).toEqual({ passed: 3, failed: 0, total: 3 });
  });

  it("has a row for a check no test speaks for, and for one that ended otherwise than its test", () => {
    const detail = withChecks(
      { text: "Looks right", state: "passed", test: null, proof: [proof("picture", "screenshot", "A picture")] },
      {
        text: "Feels right",
        state: "failed",
        test: "src/menu.test.ts › lists dishes",
        proof: [proof("r", "log", "r")],
      },
    );
    const rows = rowsOf(detail, read(log(VITEST), "r"));
    expect(rows.map((r) => [r.kind, nameOf(r)])).toEqual([
      ["check", "Feels right"],
      ["check", "Looks right"],
      ["test", "src/place.test.ts"],
      ["test", "src/menu.test.ts"],
    ]);
  });

  it("says nothing of a result of an older candidate", () => {
    const detail = lateOrders();
    const newer: TaskDetail = {
      ...detail,
      card: { ...detail.card, candidate: "B" },
      candidates: [...detail.candidates, { ...detail.candidates[0]!, letter: "B" }],
    };
    expect(runsOf(newer)).toEqual([]);
    const rows = rowsOf(newer, read());
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.kind === "check" && r.state === "notRun")).toBe(true);
    expect(tallyOf(newer)).toEqual({ passed: 0, failed: 0, total: 3 });
    expect(tallyOf(detail)).toEqual({ passed: 1, failed: 1, total: 3 });
  });
});

describe("a test the task adds", () => {
  const isNew = (patch: string) => addedTests(parsePatch(patch));
  const patch = (path: string, ...lines: string[]) => {
    const count = (mark: string) => lines.filter((l) => !l.startsWith(mark)).length;
    return `--- a/${path}\n+++ b/${path}\n@@ -1,${count("+")} +1,${count("-")} @@\n${lines.join("\n")}\n`;
  };

  it("is declared on a line of the change", () => {
    const added = isNew(patch("src/a.test.ts", '+it("adds a note", () => {', " });"));
    expect(added(leaf(["src/a.test.ts", "adds a note"]))).toBe(true);
    expect(added(leaf(["src/a.test.ts", "adds"]))).toBe(false);
    expect(added(leaf(["src/b.test.ts", "adds a note"]))).toBe(false);
  });

  it("is not one whose line only changed or moved", () => {
    const moved = isNew(patch("a_test.go", "-func TestAdds(t *testing.T) {", "+func TestAdds(test *testing.T) {"));
    expect(moved(leaf(["pkg", "TestAdds"]))).toBe(false);
  });

  it("is new with each of its cases", () => {
    const added = isNew(patch("tests/CartShould.cs", "+    public void Adds(int count)"));
    expect(added(leaf(["Acme.CartShould", "Adds", "Adds(count: 2)"]))).toBe(true);
  });
});

describe("what a test says", () => {
  it("leaves out both values and the frame it is shown at", () => {
    const failed = failedRow(rowsOf(lateOrders(), read()))!;
    expect(messageOf(failed.test, reader.links)).toEqual(["Assert.Equal() Failure: values differ"]);
  });

  it("keeps the other files of the stack", () => {
    const test: RecordedTest = {
      ...leaf(["src/a.test.ts", "adds"]),
      output: ["Error: no shop", "", "", "    at place (src/place.ts:31:9)", "    at node:internal/main:1", ""],
    };
    expect(messageOf(test, reader.links)).toEqual(["Error: no shop", "", "    at place (src/place.ts:31:9)"]);
  });
});

describe("the test a check names", () => {
  const tests = [leaf(["src/a.test.ts", "adds a note"]), leaf(["src/b.test.ts", "adds a note"])];

  it("is found whatever stands between its file and its name", () => {
    for (const mark of ["›", ">", "::", "#"])
      expect(testsNamed(tests, `src/a.test.ts ${mark} adds a note`)).toEqual([tests[0]]);
  });

  it("is found when the run stood in a folder of the project", () => {
    expect(testsNamed(tests, "web/src/b.test.ts › adds a note")).toEqual([tests[1]]);
  });

  it("is not another one", () => {
    expect(testsNamed(tests, "src/c.test.ts › adds a note")).toEqual([]);
    expect(testsNamed(tests, " ")).toEqual([]);
  });
});

describe("a run", () => {
  it("knows the folder its command went to", () => {
    expect(readRun(proof("r", "log", "x"), log(VITEST, "cd web/app && pnpm vitest run"), reader)?.dir).toBe("web/app");
  });

  it("is none when the log is something else or shows no tests", () => {
    expect(readRun(proof("r", "log", "x"), "just text", reader)).toBeNull();
    expect(readRun(proof("r", "log", "x"), log("built", "npm run build"), reader)).toBeNull();
  });
});

describe("the files of a task", () => {
  const detail = lateOrders();

  it("are in its own checkout, whichever worktree the run was made in", () => {
    const people = [{ ...tester1, worktree: WORKTREE }];
    const files = filesOf(
      { ...detail, people, workspace: { ...detail.workspace, path: "/work/52/web" } },
      "/project",
      "web",
    );
    expect(files).toMatchObject({ root: "/work/52/web", top: "/work/52" });
    expect(pathsOf(files, `${WORKTREE}/web/src/a.ts`)[0]).toBe("/work/52/web/src/a.ts");
    expect(pathsOf(files, "./src/a.ts", "app")).toEqual([
      "/work/52/web/src/a.ts",
      "/work/52/web/app/src/a.ts",
      "/work/52/src/a.ts",
    ]);
  });

  it("are this window's while its checkout is not there", () => {
    const gone = { ...detail, workspace: { ...detail.workspace, state: "none" as const, path: null } };
    expect(filesOf(gone, "/project").root).toBe("/project");
  });

  it("say where a test without a printed place is", () => {
    expect(placeOf(leaf(["src/a.test.ts", "adds"]))).toEqual({
      path: "src/a.test.ts",
      resolve: "path",
      test: ["adds"],
    });
    expect(placeOf(leaf(["orders", "adds"]))).toBeNull();
  });
});

describe("the lines of a test", () => {
  it("are all of it, with its attributes", () => {
    const text = [
      "class A",
      "{",
      "    [Fact]",
      "    void Adds()",
      "    {",
      "        One();",
      "",
      "        Two();",
      "    }",
      "",
      "    [Fact]",
      "}",
    ].join("\n");
    expect(windowOf(text, 7, "Adds")).toEqual({ from: 2, to: 8 });
    const python = ["@mark", "def test_adds():", "    one()", "", "    two()", "", "def test_b():"].join("\n");
    expect(windowOf(python, 4, "test_adds")).toEqual({ from: 0, to: 4 });
  });

  it("are those around the place when it is long or stands elsewhere", () => {
    const body = Array.from({ length: 60 }, (_, i) => `  line ${i}`);
    expect(windowOf(['it("adds", () => {', ...body, "});"].join("\n"), 40, "adds")).toEqual({ from: 28, to: 46 });
    expect(windowOf(body.join("\n"), 2, "missing")).toEqual({ from: 0, to: 6 });
  });
});

it("calls a Tester by the role alone while there is one", () => {
  const detail = lateOrders();
  expect(whoIn(detail, "Tester-1")).toBe("Tester");
  expect(whoIn({ ...detail, people: [{ ...tester1, name: "Tester-2" }] }, "Tester-1")).toBe("Tester 1");
});

describe("running checks again", () => {
  const factory = (over: Partial<FactorySnapshot> = {}) => tableForTwo(over);

  it("is possible while the newest candidate is tested, not once it came back", () => {
    const detail = lateOrders();
    expect(canRunAgain(detail, factory())).toBe(true);
    const back = { ...detail, candidates: detail.candidates.map((c) => ({ ...c, state: "returned" as const })) };
    expect(canRunAgain(back, factory())).toBe(false);
    expect(canRunAgain({ ...detail, card: { ...detail.card, state: "done" } }, factory())).toBe(false);
    const { host } = factory();
    expect(canRunAgain(detail, factory({ host: { ...host, connected: false } }))).toBe(false);
  });
});
