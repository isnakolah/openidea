import { describe, expect, it } from "vitest";
import { classifyOutputLine, colorPlainSpans, colorPlainText, type OutputColorKind } from "./outputColors";

const kinds = (text: string) =>
  classifyOutputLine(text).map((r) => [text.slice(r.start, r.end), r.kind] as [string, OutputColorKind]);

describe("classifyOutputLine", () => {
  it("colours the psql failure from the design", () => {
    const line =
      'psql: error: connection to server at "psql-orders-nonprod-eus2-001.postgres.database.azure.com" (10.112.24.11), port 5432 failed: FATAL:  password authentication failed for user "nakolahdaniel1@gmail.com"';
    expect(kinds(line)).toEqual([
      ["psql: error:", "errorLabel"],
      ['"psql-orders-nonprod-eus2-001.postgres.database.azure.com"', "host"],
      ["10.112.24.11", "host"],
      ["5432", "number"],
      ["failed:", "errorLabel"],
      ["FATAL:", "errorLabel"],
      ["failed", "error"],
      ['"nakolahdaniel1@gmail.com"', "string"],
    ]);
  });

  it("colours warnings, success and bracketed labels", () => {
    expect(kinds("warning: unused variable `x`")).toEqual([["warning:", "warnLabel"]]);
    expect(kinds("[WARN] disk almost full")).toEqual([["[WARN]", "warnLabel"]]);
    expect(kinds("[ERROR] Failed to execute goal")).toEqual([
      ["[ERROR]", "errorLabel"],
      ["Failed", "error"],
    ]);
    expect(kinds("test result: ok. 12 passed")).toEqual([
      ["ok", "success"],
      ["12", "number"],
      ["passed", "success"],
    ]);
    expect(kinds("Exception in thread main java.lang.NullPointerException")).toEqual([
      ["Exception", "error"],
      ["java.lang.NullPointerException", "error"],
    ]);
  });

  it("leaves paths, URLs, identifiers and counts of nothing alone", () => {
    expect(kinds("  export LDFLAGS=-L/opt/homebrew/opt/libpq/lib")).toEqual([]);
    expect(kinds("see https://example.com:8080/v1/items?id=42")).toEqual([]);
    expect(kinds("built eus2 and utf8 targets")).toEqual([]);
    expect(kinds("0 errors, no warnings")).toEqual([]);
    expect(kinds("don't panic, it's fine")).toEqual([["panic", "error"]]);
  });

  it("colours hosts with ports, localhost and numbers with units", () => {
    expect(kinds("Listening on localhost:3000 in 10.4s")).toEqual([
      ["localhost:3000", "host"],
      ["10.4s", "number"],
    ]);
    expect(kinds("connected to db.internal:5432 (85%)")).toEqual([
      ["db.internal:5432", "host"],
      ["85%", "number"],
    ]);
    expect(kinds("open index.ts")).toEqual([]);
    expect(kinds("2026-12-09 12:00:01.250 started 3 workers")).toEqual([["3", "number"]]);
  });

  it("returns nothing for an empty or huge line", () => {
    expect(classifyOutputLine("")).toEqual([]);
    expect(classifyOutputLine("error ".repeat(1000))).toEqual([]);
  });
});

describe("colorPlainSpans", () => {
  it("colours plain lines and leaves lines with their own colour alone", () => {
    const out = colorPlainSpans([
      { text: "error: boom\n" },
      { text: "error", fg: "var(--ansi-magenta)" },
      { text: " again 42" },
    ]);
    expect(out).toEqual([
      { text: "error:", fg: "var(--ansi-red)", bold: true },
      { text: " boom" },
      { text: "\n" },
      { text: "error", fg: "var(--ansi-magenta)" },
      { text: " again 42" },
    ]);
  });

  it("splits plain text into coloured spans", () => {
    expect(colorPlainText('port 5432 "x"')).toEqual([
      { text: "port " },
      { text: "5432", fg: "var(--ansi-cyan)" },
      { text: " " },
      { text: '"x"', fg: "var(--ansi-green)" },
    ]);
  });
});
