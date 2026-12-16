import { beforeEach, expect, it } from "vitest";
import { diffRows, isSecretColumn, newValues, shortAfter, watch, watchedTables, type RowsOf } from "./rows";

const rows = (...list: (string | null)[][]): RowsOf => ({
  source: "db",
  schema: "public",
  table: "Todo",
  columns: ["Id", "Title", "CompletedOn"],
  key: ["Id"],
  rows: list,
});

beforeEach(() => localStorage.clear());

it("lists added, changed and removed rows with their values", () => {
  const changes = diffRows(
    rows(["1", "Write it", null], ["2", "Old", null]),
    rows(["1", "Write it", "2026-12-15"], ["3", "New", null]),
  );
  expect(changes.map((c) => [c.kind, c.key, c.columns])).toEqual([
    ["updated", "Id = 1", [{ column: "CompletedOn", before: null, after: "2026-12-15" }]],
    [
      "added",
      "Id = 3",
      [
        { column: "Id", before: null, after: "3" },
        { column: "Title", before: null, after: "New" },
      ],
    ],
    [
      "removed",
      "Id = 2",
      [
        { column: "Id", before: "2", after: null },
        { column: "Title", before: "Old", after: null },
        { column: "CompletedOn", before: null, after: null },
      ],
    ],
  ]);
});

it("claims nothing the first time, when there is no before", () => {
  expect(diffRows(undefined, rows(["1", "a", null]))).toEqual([]);
});

it("claims no added or removed row when only a part of a big table was read", () => {
  const many = Array.from({ length: 300 }, (_, i) => [String(i), "x", null]);
  expect(diffRows(rows(...many), rows(...many.slice(1), ["900", "older", null]))).toEqual([]);
});

it("puts what changed before who and when", () => {
  const read = (...row: (string | null)[]): RowsOf => ({
    ...rows(),
    columns: ["Id", "LastUpdatedOn", "Version", "Title"],
    rows: [row],
  });
  const [change] = diffRows(read("1", null, "1", "a"), read("1", "now", "2", "b"));
  expect(change!.columns.map((c) => c.column)).toEqual(["Title", "LastUpdatedOn", "Version"]);
});

it("shortens the start a value kept, between words", () => {
  expect(shortAfter("Write the API contract", "Write the API contract, v2")).toBe("…, v2");
  expect(shortAfter("Write the API contract", "Write the API control")).toBe("…control");
  expect(shortAfter("2026-12-16 01:54:44", "2026-12-16 01:55:00")).toBe("2026-12-16 01:55:00");
  expect(shortAfter("1", "12")).toBe("12");
  expect(shortAfter(null, "x")).toBe("x");
  expect(shortAfter("Write the API contract", "Write the API contract")).toBe("Write the API contract");
});

it("remembers which tables an endpoint writes, four at most", () => {
  const change = (table: string) => ({ table, kind: "added" as const, rows: 1 });
  watch("POST /todos", ["A", "B", "B", "C", "D", "E"].map(change));
  watch("GET /todos", []);
  expect(watchedTables("POST /todos")).toEqual(["A", "B", "C", "D"]);
  expect(watchedTables("GET /todos")).toEqual([]);
});

it("knows the columns that hold secrets", () => {
  expect(["PasswordHash", "refresh_token", "ApiKey", "salt"].every(isSecretColumn)).toBe(true);
  expect(["Title", "CompletedOn"].some(isSecretColumn)).toBe(false);
});

const query = (sql: string) => ({ ms: 1, sql, values: null, verb: sql.split(" ")[0]!, tables: ["Todo"], at: null });
const dated: RowsOf = {
  ...rows(),
  columns: ["Id", "Title", "CompletedOn", "LastUpdatedOn"],
  rows: [
    ["1", "Older", null, "2026-12-15 10:00:00"],
    ["2", "Write it", "2026-12-16 10:00:00", "2026-12-16 10:00:00"],
    ["3", "Never changed", null, null],
  ],
};

it("shows the columns a first update set, of the newest row, and says their old value isn't known", () => {
  const sql = 'UPDATE "Todo" SET "CompletedOn" = @p0, "LastUpdatedOn" = @p1 WHERE "Id" = @p2 AND "Title" = @p3';
  expect(newValues(dated, { table: "Todo", kind: "updated", rows: 1 }, [query(sql)])).toEqual([
    {
      table: { source: "db", schema: "public", table: "Todo" },
      kind: "updated",
      key: "Id = 2",
      keyValues: { Id: "2" },
      columns: [
        { column: "CompletedOn", before: null, after: "2026-12-16 10:00:00" },
        { column: "LastUpdatedOn", before: null, after: "2026-12-16 10:00:00" },
      ],
      unknown: true,
    },
  ]);
});

it("shows every value of a first added row", () => {
  const [added] = newValues(dated, { table: "Todo", kind: "added", rows: 1 }, [query('INSERT INTO "Todo"')]);
  expect(added!.columns.map((c) => c.column)).toEqual(["Id", "Title", "CompletedOn", "LastUpdatedOn"]);
});

it("guesses no row when the table doesn't say which is the newest, or the statement what it set", () => {
  const change = { table: "Todo", kind: "updated", rows: 1 } as const;
  const undated = { ...dated, columns: ["Id", "Title", "Done", "Note"] };
  expect(newValues(undated, change, [query('UPDATE "Todo" SET "Done" = @p0')])).toEqual([]);
  expect(newValues(dated, change, [])).toEqual([]);
  expect(newValues(dated, { ...change, kind: "removed" }, [])).toEqual([]);
});
