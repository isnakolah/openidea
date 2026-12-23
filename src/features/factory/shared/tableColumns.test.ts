import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  columnKinds,
  LEAST_WIDTH,
  resetColumnWidths,
  resized,
  setColumnWidths,
  tabSeparated,
  useColumnWidths,
} from "./tableColumns";

const kindOf = (...cells: string[]) =>
  columnKinds(
    cells.map((c) => ["Name", c]),
    2,
  )[1];

describe("what a column holds", () => {
  it("is numbers when every row is one, whatever its unit", () => {
    expect(kindOf("3", "5", "12")).toBe("number");
    expect(kindOf("22:00", "01:00", "21:30")).toBe("number");
    expect(kindOf("€38.50", "€21.00", "€1,064.20")).toBe("number");
    expect(kindOf("12 %", "-3 %", "+0.5%")).toBe("number");
    expect(kindOf("640 MB", "1.3 GB")).toBe("number");
    expect(kindOf("1.240.500", "10 000")).toBe("number");
  });

  it("is not numbers for a single word, a date, a version or a ticket", () => {
    expect(kindOf("3", "5", "none left")).toBe("short");
    expect(kindOf("2026-12-08", "2026-12-09")).toBe("short");
    expect(kindOf("4.7.1", "4.8.0")).toBe("short");
    expect(kindOf("CRT-733", "CRT-741")).toBe("short");
  });

  it("looks past cells without a value, and is not numbers without any", () => {
    expect(kindOf("3", "", "–", "n/a")).toBe("number");
    expect(kindOf("", "-", "")).toBe("short");
  });

  it("is long when one of all its rows is", () => {
    const rows = Array.from({ length: 30 }, () => "Refunded");
    expect(kindOf(...rows)).toBe("short");
    expect(kindOf(...rows, "Guest came to collect, door closed")).toBe("long");
  });

  it("keeps the first column on one line up to a longer name", () => {
    expect(columnKinds([["Kitchen 14, lunch and dinner"], ["Bar Lumen"]], 1)).toEqual(["short"]);
    expect(columnKinds([["The kitchen behind the old station, open for lunch only"]], 1)).toEqual(["long"]);
  });

  it("knows every column of a row that is too short", () => {
    expect(columnKinds([["Nove", "3"], ["Lumen"]], 3)).toEqual(["short", "number", "short"]);
  });
});

describe("the widths of the columns", () => {
  it("change one at a time and stop at the least", () => {
    expect(resized([100, 80, 60], 1, 96.4)).toEqual([100, 96, 60]);
    expect(resized([100, 80, 60], 1, 3)).toEqual([100, LEAST_WIDTH, 60]);
  });

  it("are kept by the table, until they are reset or its columns change", () => {
    const { result, rerender } = renderHook(({ id, count }) => useColumnWidths(id, count), {
      initialProps: { id: "CRT-1:0", count: 2 },
    });
    expect(result.current).toBeUndefined();
    act(() => setColumnWidths("CRT-1:0", [90, 120]));
    expect(result.current).toEqual([90, 120]);
    rerender({ id: "CRT-1:0:wide", count: 2 });
    expect(result.current).toBeUndefined();
    rerender({ id: "CRT-1:0", count: 3 });
    expect(result.current).toBeUndefined();
    rerender({ id: "CRT-1:0", count: 2 });
    act(() => resetColumnWidths("CRT-1:0"));
    expect(result.current).toBeUndefined();
  });
});

it("copies a cell for each tab, also when it had a line break or a tab in it", () => {
  expect(
    tabSeparated([
      ["Shop", "Late"],
      ["Trattoria\nNove", " 3\t"],
    ]),
  ).toBe("Shop\tLate\nTrattoria Nove\t3");
});
