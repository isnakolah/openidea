import { describe, expect, it } from "vitest";
import { colorPlainText } from "./outputColors";
import { sqlInOutput, sqlStart, sqlTokens } from "./sqlTokens";

/** The coloured words of a line, as `kind:text`. */
const tokens = (text: string) => sqlTokens(text)[0].map((r) => `${r.kind}:${text.slice(r.start, r.end)}`);

/** Each line's SQL words, or null where the line has none. */
function sqlOf(output: string): (string | null)[] {
  const lines = output.split("\n");
  return lines.map((text, i) => {
    const sql = sqlInOutput(i, (n) => lines[n]);
    return sql && sql.ranges.map((r) => text.slice(r.start, r.end)).join(" ");
  });
}

describe("sqlTokens", () => {
  it("tells tables, columns and parameters apart", () => {
    expect(tokens(`SELECT t."Id" FROM "Todo" AS t WHERE t."OrganizationId" = @org LIMIT 20`)).toEqual([
      "keyword:SELECT",
      `column:"Id"`,
      "keyword:FROM",
      `table:"Todo"`,
      "keyword:AS",
      "keyword:WHERE",
      `column:"OrganizationId"`,
      "parameter:@org",
      "keyword:LIMIT",
      "number:20",
    ]);
  });

  it("reads a qualified table, a list of tables and an insert's columns", () => {
    expect(tokens(`FROM public."Todo" AS t, "User" u`)).toEqual([
      "keyword:FROM",
      "table:public",
      `table:"Todo"`,
      "keyword:AS",
      `table:"User"`,
    ]);
    expect(tokens(`INSERT INTO "Todo" ("Id") VALUES ($1, 'it''s')`)).toEqual([
      "keyword:INSERT",
      "keyword:INTO",
      `table:"Todo"`,
      `column:"Id"`,
      "keyword:VALUES",
      "parameter:$1",
      "string:'it''s'",
    ]);
  });

  it("leaves a table's quoted alias plain, also a derived table's, and colours a column's", () => {
    expect(tokens(`SELECT "f"."Token" AS "Key" FROM "Version" AS "f" JOIN "Todo" "t" ON "t"."Id" = 1`)).toEqual([
      "keyword:SELECT",
      `column:"Token"`,
      "keyword:AS",
      `column:"Key"`,
      "keyword:FROM",
      `table:"Version"`,
      "keyword:AS",
      "keyword:JOIN",
      `table:"Todo"`,
      "keyword:ON",
      `column:"Id"`,
      "number:1",
    ]);
    const names = (text: string) => tokens(text).filter((t) => !t.startsWith("keyword"));
    expect(names(`FROM (SELECT "Id" FROM "Todo") AS "t0", "User" AS "u" WHERE "u"."Name" = 1`)).toEqual([
      `column:"Id"`,
      `table:"Todo"`,
      `table:"User"`,
      `column:"Name"`,
      "number:1",
    ]);
    const [, open] = sqlTokens("FROM (");
    expect(sqlTokens(`) AS "t0"`, 0, open)[0].map((r) => r.kind)).toEqual(["keyword"]);
  });

  it("carries a comment or a string over to the next line", () => {
    const [, state] = sqlTokens("SELECT 1 /* one");
    expect(sqlTokens("two */ , 2", 0, state)[0].map((r) => r.kind)).toEqual(["comment", "number"]);
  });
});

describe("sqlInOutput", () => {
  it("follows an EF Core query from its first line to the next log entry", () => {
    const log = `[20:06:41 INF] Executed DbCommand (4ms) [Parameters=[@org='?' (DbType = Int32)]]
SELECT t."Id", t."Title"
FROM "Todo" AS t
WHERE t."OrganizationId" = @org
    AND NOT t."IsDeleted"
LIMIT 20
[20:06:41 INF] HTTP GET /api/v1/todos 200`;
    expect(sqlOf(log)).toEqual([
      null,
      `SELECT "Id" "Title"`,
      `FROM "Todo" AS`,
      `WHERE "OrganizationId" @org`,
      `AND NOT "IsDeleted"`,
      "LIMIT 20",
      null,
    ]);
  });

  it("follows Hibernate's formatted SQL", () => {
    const log = `Hibernate:
    select
        o1_0.id,
        o1_0.status
    from
        orders o1_0
    where
        o1_0.id=?
2026-12-16T10:00:00 INFO done`;
    expect(sqlOf(log)).toEqual([null, "select", "id", "status", "from", "orders", "where", "id ?", null]);
  });

  it.each([
    ["Hibernate: select o1_0.id from orders o1_0 where o1_0.id=?", 11],
    [`prisma:query SELECT "User"."id" FROM "User"`, 13],
    [`  User Load (0.3ms)  SELECT "users".* FROM "users"`, 21],
    [`(0.001) SELECT * FROM orders; args=()`, 8],
    [`verticalslice=# SELECT t."Title" FROM "Todo" AS t;`, 16],
    [`mysql> select title from todo;`, 7],
    [`UPDATE "Todo" SET "Title" = @p0`, 0],
    [`DELETE FROM sessions WHERE expired`, 0],
    ["CREATE TABLE IF NOT EXISTS todo (", 0],
  ])("finds the statement in %s", (line, at) => {
    expect(sqlStart(line)).toBe(at);
  });

  it.each([
    "select a file from the list",
    "Select one option from the menu",
    "select files from disk",
    "Please select a value",
    "update the lockfile and try again",
    "UPDATE: the server moved",
    "delete from the cache when stale",
    "Run with the --verbose flag",
    "create table failed",
    "SELECT",
  ])("leaves %s alone", (line) => {
    expect(sqlInOutput(0, (i) => [line, "and then go on."][i])).toBeNull();
  });

  it("ends a statement at its semicolon and before a sentence", () => {
    expect(sqlOf(`shop=# SELECT t."Title" FROM "Todo" AS t;\n Title\n-------\n Write it`).slice(1)).toEqual([
      null,
      null,
      null,
    ]);
    expect(sqlOf(`SELECT "Id" FROM "Todo"\nand that was all.`)[1]).toBeNull();
  });

  it("follows a statement typed over several prompts", () => {
    expect(sqlOf(`shop=# SELECT *\nshop-# FROM "Todo"\nshop-# LIMIT 2;`)).toEqual(["SELECT", `FROM "Todo"`, "LIMIT 2"]);
  });
});

describe("colorPlainText with SQL", () => {
  it("uses the scheme's SQL colours and keeps the meaning colours around them", () => {
    const spans = colorPlainText(`(0.3ms) SELECT "Id" FROM "Todo"; took 42`).filter((s) => s.fg);
    expect(spans.map((s) => [s.text, s.fg])).toEqual([
      ["0.3ms", "var(--ansi-cyan)"],
      ["SELECT", "var(--syn-sql-keyword)"],
      [`"Id"`, "var(--syn-sql-column)"],
      ["FROM", "var(--syn-sql-keyword)"],
      [`"Todo"`, "var(--syn-sql-table)"],
      ["42", "var(--ansi-cyan)"],
    ]);
  });
});
