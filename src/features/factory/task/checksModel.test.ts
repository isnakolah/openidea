import { describe, expect, it } from "vitest";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import type { RecordedTest } from "@/workbench/contributions";
import { closedShop, failedRun, RULE_TEST } from "../sample/checks";
import { tableForTwo } from "../sample/table";
import { ROOT } from "../sample/task-files";
import { proof } from "../sample/task-parts";
import {
  canRunAgain,
  countOf,
  filesOf,
  firstFailed,
  pathsOf,
  placeOf,
  readRun,
  rowsOf,
  runsOf,
  tallyOf,
  testsNamed,
  windowOf,
  type ReadRun,
} from "./checksModel";
import { recordedRun } from "./recordedRun.fixture";

const reader = { read: () => recordedRun(), links: () => [], open: async () => {} };
const read = (): ReadonlyMap<string, ReadRun> => {
  const run = readRun(proof("closed-run", "log", "pnpm vitest run --coverage"), failedRun, reader)!;
  return new Map([[run.proof.digest, run]]);
};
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

describe("the rows of the checks", () => {
  it("has each check with its own tests, what failed first, and the rest of the run after them", () => {
    const rows = rowsOf(closedShop(), read());
    expect(rows.map((r) => (r.kind === "check" ? r.check.text : r.test.name))).toEqual([
      "An order at closing time is refused",
      "An order during opening hours is accepted",
      "A shop that is away takes no orders",
      "The guest sees when the shop opens again",
      RULE_TEST,
      "src/menu/menu.test.ts",
    ]);
    expect(rows[0]!.children.map((c) => c.test.name)).toEqual(["refuses an order at closing time"]);
    expect(rows[3]!.children[0]!.children).toHaveLength(2);
    // Only the test no check names is left of the shared file.
    expect(rows[4]!.children.map((c) => c.test.name)).toEqual(["refuses an order after closing"]);
    expect(countOf(rows)).toEqual({ passed: 8, failed: 1, total: 9 });
  });

  it("leaves out what passed when that is not wanted", () => {
    const rows = rowsOf(closedShop(), read(), false);
    expect(rows.map((r) => r.key)).toEqual(["check:check-2"]);
  });

  it("says nothing of a result of an older candidate", () => {
    const detail = closedShop();
    const newer: TaskDetail = {
      ...detail,
      card: { ...detail.card, candidate: "B" },
      candidates: [...detail.candidates, { ...detail.candidates[0]!, letter: "B" }],
    };
    expect(runsOf(newer)).toEqual([]);
    const rows = rowsOf(newer, read());
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.kind === "check" && r.state === "notRun" && !r.children.length)).toBe(true);
    expect(tallyOf(newer)).toEqual({ passed: 0, failed: 0, total: 4 });
    expect(tallyOf(detail)).toEqual({ passed: 3, failed: 1, total: 4 });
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
    const text = failedRun.replace("Command: pnpm", "Command: cd web/app && pnpm");
    expect(readRun(proof("r", "log", "x"), text, reader)?.dir).toBe("web/app");
  });

  it("is none when the log is something else or shows no tests", () => {
    expect(readRun(proof("r", "log", "x"), "just text", reader)).toBeNull();
    const none = { ...reader, read: () => ({ tests: [], passed: 0, failed: 0, skipped: 0 }) };
    expect(readRun(proof("r", "log", "x"), failedRun, none)).toBeNull();
  });
});

describe("the files of a task", () => {
  const detail = closedShop();

  it("are in its own checkout, whichever worktree the run was made in", () => {
    const files = filesOf({ ...detail, workspace: { ...detail.workspace, path: "/work/56/web" } }, "/project", "web");
    expect(files).toMatchObject({ root: "/work/56/web", top: "/work/56" });
    expect(pathsOf(files, `${ROOT}/web/src/a.ts`)[0]).toBe("/work/56/web/src/a.ts");
    expect(pathsOf(files, "./src/a.ts", "app")).toEqual([
      "/work/56/web/src/a.ts",
      "/work/56/web/app/src/a.ts",
      "/work/56/src/a.ts",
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

  it("show a test from its name on", () => {
    const text = Array.from({ length: 40 }, (_, i) => (i === 20 ? 'it("adds", () => {' : `line ${i}`)).join("\n");
    expect(windowOf(text, 24, "adds")).toEqual({ from: 20, to: 27 });
    expect(windowOf(text, 2, "missing")).toEqual({ from: 0, to: 6 });
  });
});

describe("running checks again", () => {
  const factory = (over: Partial<FactorySnapshot> = {}) => tableForTwo(over);

  it("is possible while the newest candidate is tested, not once it came back", () => {
    const detail = closedShop();
    expect(canRunAgain(detail, factory())).toBe(true);
    const back = { ...detail, candidates: detail.candidates.map((c) => ({ ...c, state: "returned" as const })) };
    expect(canRunAgain(back, factory())).toBe(false);
    expect(canRunAgain({ ...detail, card: { ...detail.card, state: "done" } }, factory())).toBe(false);
    const { host } = factory();
    expect(canRunAgain(detail, factory({ host: { ...host, connected: false } }))).toBe(false);
  });
});

it("finds the first failed test inside a file", () => {
  expect(firstFailed(recordedRun().tests)?.name).toBe("refuses an order at closing time");
});
