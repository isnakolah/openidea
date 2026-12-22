import { describe, expect, it } from "vitest";
import { covered } from "../sample/checks";
import { coverageOf, percentOf, suiteAt, windowsOf } from "./coverage";

describe("the coverage of changed lines", () => {
  it("counts only lines that can run and were changed, the least covered file first", () => {
    const { files, lines, covered: reached, branchesMissed, unmeasured, whole } = coverageOf(covered());
    expect(files.map((f) => f.path)).toEqual(["src/orders/placeOrder.ts", "src/checkout/ClosedNotice.tsx"]);
    expect(files[0]).toMatchObject({ covered: 2, partial: 1, missed: 1, branches: 4, branchesMissed: 1 });
    expect([reached, lines, branchesMissed]).toEqual([7, 8, 1]);
    expect(unmeasured).toEqual(["src/orders/placeOrder.test.ts"]);
    expect(whole).toEqual({ covered: 12, total: 14 });
  });

  it("lists what no test runs, neighbours of a kind together", () => {
    const { suite } = covered();
    const line = (at: number, hits: number) => ({ line: at, hits, branchesTotal: 0, branchesCovered: 0 });
    const file = { ...suite.files[0]!, path: "a.ts", lines: [line(1, 1), line(2, 0), line(3, 0), line(5, 0)] };
    const of = coverageOf({ suite: { ...suite, files: [file] }, changed: [{ path: "a.ts", lines: [1, 2, 3, 5] }] });
    expect(of.files[0]!.gaps).toEqual([
      { from: 2, to: 3, mark: "uncovered", branches: 0 },
      { from: 5, to: 5, mark: "uncovered", branches: 0 },
    ]);
  });

  it("is a full percentage only when nothing is missed", () => {
    expect(percentOf(199, 200)).toBe(99);
    expect(percentOf(3, 3)).toBe(100);
    expect(percentOf(0, 0)).toBeNull();
  });

  it("shows the changed lines with what is around them, once", () => {
    expect(windowsOf([1, 4, 30])).toEqual([
      { from: 0, to: 7 },
      { from: 27, to: 33 },
    ]);
  });

  it("gives the editor whole paths", () => {
    expect(suiteAt(covered().suite, "/work").files[1]!.path).toBe("/work/src/menu/menu.ts");
  });
});
