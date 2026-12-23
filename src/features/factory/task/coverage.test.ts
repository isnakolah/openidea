import { describe, expect, it } from "vitest";
import type { FactoryCoverage } from "@/platform/ipc";
import { ORDER_FLOW, ORDER_SERVICE } from "../sample/changes";
import { orderCoverageOf } from "../sample/checks";
import { coverageOf, countsOf, percentOf, shareOf, suiteAt, windowsOf, type Measured } from "./coverage";

const line = (at: number, hits: number) => ({ line: at, hits, branchesTotal: 0, branchesCovered: 0 });
const report = (files: Record<string, number[]>, changed: string[]): FactoryCoverage => ({
  ...orderCoverageOf(false),
  suite: {
    runner: "x",
    hasBranches: false,
    files: Object.entries(files).map(([path, hits]) => ({
      path,
      lines: hits.map((h, i) => line(i, h)),
      linesTotal: hits.length,
      linesCovered: hits.filter(Boolean).length,
      branchesTotal: 0,
      branchesCovered: 0,
    })),
  },
  changed: changed.map((path) => ({ path, lines: [0, 1, 2, 3] })),
});

describe("the coverage of changed lines", () => {
  it("counts only lines that can run and were changed", () => {
    const { files, lines, covered, branchesMissed } = coverageOf(orderCoverageOf(true));
    expect(files.map((f) => f.path)).toEqual([ORDER_SERVICE]);
    expect(files[0]!.changed).toMatchObject({ covered: 3, partial: 1, missed: 0, branches: 2, branchesMissed: 1 });
    expect([covered, lines, branchesMissed]).toEqual([4, 4, 1]);
  });

  it("has the least covered file first", () => {
    const { files } = coverageOf(report({ "a.ts": [1, 1], "b.ts": [0, 1] }, ["a.ts", "b.ts"]));
    expect(files.map((f) => f.path)).toEqual(["b.ts", "a.ts"]);
  });

  it("names what should be in the report and is not: no test, no text", () => {
    expect(coverageOf(orderCoverageOf(true)).unmeasured).toEqual([]);
    const { unmeasured } = coverageOf(report({ "a.ts": [1] }, ["b.ts", "b.test.ts", ORDER_FLOW]));
    expect(unmeasured).toEqual(["b.ts"]);
  });

  it("lists what no test runs, neighbours of a kind together", () => {
    const { files } = coverageOf(report({ "a.ts": [1, 0, 0, 1, 0] }, ["a.ts"]));
    expect(files[0]!.changed.gaps).toEqual([{ from: 1, to: 2, mark: "uncovered", branches: 0 }]);
  });
});

describe("the whole report", () => {
  const names = (nodes: readonly Measured[]): unknown[] =>
    nodes.map((n) => (n.kind === "folder" ? [n.name, ...names(n.children)] : n.name));

  it("stands in its folders, what changed first, each with the sum of what is in it", () => {
    const { roots, whole } = coverageOf(orderCoverageOf(false));
    const [src] = roots as [Measured & { kind: "folder" }];
    expect(src.children.map((n) => n.name)).toEqual(["Orders", "Bookings", "Menu", "Payments", "Shops"]);
    expect(names([src.children[0]!])).toEqual([
      ["Orders", ["Kitchen", "KitchenQueue.cs"], "OrderService.cs", "OrdersController.cs"],
    ]);
    expect(countsOf(src)).toEqual({ linesCovered: 1914, linesTotal: 2199, branchesCovered: 402, branchesTotal: 509 });
    expect(whole).toEqual({ covered: 1914, total: 2199 });
  });

  it("has a folder with only another one in it as one row", () => {
    const { roots } = coverageOf(report({ "src/main/java/A.java": [1], "src/main/java/B.java": [1] }, []));
    expect(names(roots)).toEqual([["src/main/java", "A.java", "B.java"]]);
  });
});

it("is all or nothing only when it is", () => {
  expect(percentOf(199, 200)).toBe(99);
  expect(percentOf(1, 900)).toBe(1);
  expect(percentOf(42, 43)).toBe(98);
  expect(percentOf(3, 3)).toBe(100);
  expect(percentOf(0, 0)).toBeNull();
  expect(shareOf(1914, 2199)).toEqual(["87%", "(1\u00a0914/2\u00a0199)"]);
  expect(shareOf(0, 0)).toEqual(["–", ""]);
});

it("shows the changed lines with what leads to them, once", () => {
  expect(windowsOf([4, 6, 30])).toEqual([
    { from: 1, to: 7 },
    { from: 27, to: 31 },
  ]);
});

it("gives the editor whole paths", () => {
  expect(suiteAt(orderCoverageOf(false).suite, "/work").files[0]!.path).toBe(`/work/${ORDER_SERVICE}`);
});
