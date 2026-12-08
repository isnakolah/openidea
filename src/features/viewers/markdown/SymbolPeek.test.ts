import { describe, expect, it } from "vitest";
import { peekRows, type PeekRow } from "./SymbolPeek";

const lines = (rows: PeekRow[]) => rows.map((r) => ("gap" in r ? "⋯" : r.line));

describe("peekRows", () => {
  it("shows context around a short range", () => {
    expect(lines(peekRows(100, 10, 10, 8))).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    expect(lines(peekRows(100, 0, 1, 6))).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("stops at the end of the file", () => {
    expect(lines(peekRows(5, 4, 4, 8))).toEqual([2, 3, 4]);
    expect(peekRows(0, 0, 0)).toEqual([]);
  });

  it("skips the middle of a long range with ⋯", () => {
    expect(lines(peekRows(200, 10, 60, 7))).toEqual([10, 11, 12, "⋯", 58, 59, 60]);
  });
});
