import { expect, it } from "vitest";
import { hitsOf, rowsOf } from "./found";
import type { ToolEntry } from "./model";

const call = (output: unknown) =>
  ({ output: typeof output === "string" ? output : JSON.stringify(output) }) as ToolEntry;

it("reads the places a search found", () => {
  const items = [{ filePath: "a.cs", startLine: 9, lineText: "  new Todo(" }, { filePath: "b.cs" }, { name: "x" }];
  expect(hitsOf(call({ items }))).toEqual([
    { file: "a.cs", line: 9, text: "new Todo(" },
    { file: "b.cs", line: null, text: "" },
  ]);
  expect(hitsOf(call("…cut"))).toBeNull();
});

it("reads the table a query answered with", () => {
  const out = {
    statement: "select 1",
    columns: [{ name: "title" }, "n"],
    rows: [
      ["Milk", 2],
      [null, 0],
    ],
    hasMore: true,
  };
  expect(rowsOf(call(out))).toEqual({
    sql: "select 1",
    columns: ["title", "n"],
    rows: [
      ["Milk", "2"],
      ["NULL", "0"],
    ],
    more: true,
  });
  expect(rowsOf(call({ items: [] }))).toBeNull();
});
