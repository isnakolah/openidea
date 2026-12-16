import { describe, expect, it } from "vitest";
import {
  changesOf,
  formatSql,
  groupQueries,
  queriesFrom,
  queriesOf,
  readableLog,
  sqlSummary,
  withValues,
} from "./serverLog";

const EF = [
  "[19:41:08.114 INF] TodoCreateCommand handled",
  "[19:41:08.110 INF] Executed DbCommand (4ms) [Parameters=[@hash='?' (Size = 64)], CommandType='\"Text\"', CommandTimeout='30']",
  '      SELECT a."Id", a."Name"',
  '      FROM "ApplicationUserRefreshToken" AS a',
  '      WHERE a."TokenHash" = @hash',
  "[19:41:08.112 INF] Executed DbCommand (3ms) [Parameters=[@p0='42'], CommandType='\"Text\"', CommandTimeout='30']",
  '      INSERT INTO "Todo" ("Id", "Title", "Notes", "OrganizationId")',
  "      VALUES (@p0, @p1, @p2, @p3);",
  '      UPDATE "Organization" SET "Count" = @p4',
  '      WHERE "Id" = @p5;',
  "[19:41:08.121 INF] POST /api/v1/todos 201",
];

describe("serverLog", () => {
  it("reads EF Core's queries with their time, tables and values", () => {
    const queries = queriesOf(EF);
    expect(queries.map((q) => [q.verb, q.tables, q.ms, q.values])).toEqual([
      ["SELECT", ["ApplicationUserRefreshToken"], 4, null],
      ["INSERT", ["Todo"], 3, "@p0='42'"],
      ["UPDATE", ["Organization"], null, "@p0='42'"],
    ]);
    expect(queries.map(sqlSummary)).toEqual([
      "SELECT … FROM ApplicationUserRefreshToken WHERE …",
      "INSERT INTO Todo (Id, Title, Notes, …)",
      "UPDATE Organization SET Count WHERE …",
    ]);
    const stamped =
      'UPDATE "Todo" SET "LastUpdatedById" = @p0, "LastUpdatedOn" = @p1, "Title" = @p2, "Version" = @p3\nWHERE "Id" = @p4';
    expect(sqlSummary({ verb: "UPDATE", sql: stamped, tables: ["Todo"] })).toBe("UPDATE Todo SET Title, … WHERE …");
    expect(changesOf(queries)).toEqual([
      { table: "Todo", kind: "added", rows: 1 },
      { table: "Organization", kind: "updated", rows: 1 },
    ]);
  });

  it("tells a row marked deleted from one changed", () => {
    const of = (set: string) =>
      changesOf(
        queriesOf([
          "Executed DbCommand (1ms) [Parameters=[], CommandType='Text']",
          `      UPDATE "Todo" SET ${set}`,
          '      WHERE "Id" = @p1;',
        ]),
      );
    expect(of('"DeletedOn" = @p0, "Version" = @p2')).toEqual([
      { table: "Todo", kind: "updated", rows: 1, hidden: true },
    ]);
    expect(of('"IsDeleted" = 1')[0]).toMatchObject({ hidden: true });
    expect(of('"DeletedOn" = NULL')[0]).not.toHaveProperty("hidden");
    expect(of('"Title" = @p0')[0]).not.toHaveProperty("hidden");
  });

  it("reads other frameworks' queries", () => {
    const of = (line: string) => queriesOf([line]).map((q) => `${q.verb} ${q.tables} ${q.ms}`);
    expect(of("Hibernate: insert into orders (id) values (?)")).toEqual(["INSERT orders null"]);
    expect(of("2026-12-15 DEBUG org.hibernate.SQL : select o.id from orders o")).toEqual(["SELECT orders null"]);
    expect(of("2026-12-15 INFO sqlalchemy.engine.Engine SELECT users.id FROM users")).toEqual(["SELECT users null"]);
    expect(of('  User Load (0.6ms)  SELECT "users".* FROM "users"')).toEqual(["SELECT users 0.6"]);
    expect(of("Please SELECT a plan FROM the list")).toEqual([]);
  });

  it("counts a query in a loop once", () => {
    const loop = Array.from({ length: 3 }, (_, i) => `Hibernate: select r.id from role r where r.user_id = @p${i}`);
    expect(groupQueries(queriesOf(loop))).toMatchObject([{ times: 3 }]);
  });

  it("puts each clause on its line and leaves the log's own words", () => {
    expect(
      formatSql(
        'UPDATE "Todo" SET "LastUpdatedById" = @p0, "LastUpdatedOn" = @p1, "Notes" = \'a, b\', "Title" = @p2\nWHERE "Id" = @p3 AND "Version" = @p4',
      ),
    ).toBe(
      'UPDATE "Todo"\nSET "LastUpdatedById" = @p0,\n    "LastUpdatedOn" = @p1,\n    "Notes" = \'a, b\',\n    "Title" = @p2\nWHERE "Id" = @p3 AND "Version" = @p4',
    );
    const long = `INSERT INTO "T" (${Array.from({ length: 12 }, (_, i) => `"Column${i}"`).join(", ")})`;
    expect(
      formatSql(long)
        .split("\n")
        .every((l) => l.length <= 80),
    ).toBe(true);
    expect(formatSql(long).replace(/\n\s+/g, " ")).toBe(long);
    expect(formatSql(`WHERE ${"a".repeat(60)} = 1 AND b BETWEEN 1 AND 2 AND c = 3`)).toBe(
      `WHERE ${"a".repeat(60)} = 1\n    AND b BETWEEN 1 AND 2\n    AND c = 3`,
    );
    expect(formatSql("SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE a = 1")).toBe(
      "SELECT a\nFROM t\nLEFT JOIN u ON u.id = t.id\nWHERE a = 1",
    );
    expect(readableLog(EF).map((l) => l.text)).toEqual(["TodoCreateCommand handled", "POST /api/v1/todos 201"]);
  });
});

it("gives each statement of a command the values it uses", () => {
  const sql = 'INSERT INTO "A" ("X") VALUES (@p0);\nUPDATE "B" SET "Y" = @p1 WHERE "Id" = @p10;';
  const values = [
    ["@p0", "it's"],
    ["@p1", null],
    ["@p10", "•••"],
  ] as [string, string | null][];
  expect(queriesFrom(sql, 2, 0, { source: null, error: null, values }).map((q) => q.values)).toEqual([
    "@p0='it''s'",
    "@p1=NULL, @p10='•••'",
  ]);
});

describe("a query with its values written in", () => {
  it.each([
    [
      'WHERE "Slug" = @slug AND "Id" = @p1',
      "@slug='it''s' (Size = 100), @p1='7'",
      `WHERE "Slug" = 'it''s' AND "Id" = '7'`,
    ],
    ["WHERE a = $1 LIMIT $2 OFFSET $3", "$1=NULL, $2='20', $3='0'", "WHERE a = NULL LIMIT 20 OFFSET 0"],
    ["WHERE a = ? AND b = ?", "?='x', ?='true'", "WHERE a = 'x' AND b = TRUE"],
    ["WHERE a = %(id)s AND b = %(on)s", "%(id)s='x', %(on)s='False'", "WHERE a = 'x' AND b = FALSE"],
  ])("%s", (sql, values, expected) => expect(withValues({ sql, values })).toBe(expected));
  it("leaves secrets, unknown values, text and casts alone", () => {
    const sql = `SELECT '@p0', "a@p0", x::text FROM t WHERE token = @p0 AND id = @p1 AND n = @p10`;
    expect(withValues({ sql, values: "@p0='•••', @p10='3'" })).toBe(sql.replace("@p10", "'3'"));
    expect(withValues({ sql, values: null })).toBe(sql);
    expect(withValues({ sql: "a = @p0", values: "@p0='?'" })).toBe("a = @p0");
  });
});
