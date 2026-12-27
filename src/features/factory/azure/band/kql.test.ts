import { describe, expect, it } from "vitest";
import type { AzTable } from "@/platform/ipc";
import { kqlString, parseMap, parseRequests, parseRewind, requestsQuery } from "./kql";

const table = (names: string[], rows: string[][]): AzTable => ({
  columns: names.map((name) => ({ name, type: "string" })),
  rows,
});

describe("kql", () => {
  it("quotes strings for KQL", () => {
    expect(kqlString('a"b\\c')).toBe('"a\\"b\\\\c"');
  });

  it("bounds the requests query and names the roles", () => {
    const q = requestsQuery(["ca-x-api", 'odd"name']);
    expect(q).toContain("top 200 by timestamp desc");
    expect(q).toContain('"ca-x-api"');
    expect(q).toContain('"odd\\"name"');
  });

  it("reads map rows by column name and skips unknown parts", () => {
    const rows = parseMap(
      table(
        ["part", "caller", "callee", "target", "type", "n", "failed", "p95", "last_at"],
        [
          [
            "dep",
            "api",
            "",
            "psql-x.postgres.database.azure.com",
            "postgresql",
            "12",
            "1",
            "8.5",
            "2026-12-26T22:00:00Z",
          ],
          ["other", "", "", "", "", "1", "0", "0", ""],
          ["role", "", "api", "", "", "oops", "", "", ""],
        ],
      ),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ part: "dep", calls: 12, failed: 1, p95: 8.5 });
    expect(rows[1]).toMatchObject({ part: "role", callee: "api", calls: 0 });
  });

  it("reads rewind rows with their time in ms, dropping rows without one", () => {
    const rows = parseRewind(
      table(
        ["part", "t", "role", "target", "n", "failed", "p95"],
        [
          ["role", "2026-12-26T22:05:00Z", "api", "", "4", "0", "120"],
          ["dep", "", "api", "db", "4", "0", "1"],
        ],
      ),
    );
    expect(rows).toEqual([
      { part: "role", t: Date.parse("2026-12-26T22:05:00Z"), role: "api", target: "", calls: 4, failed: 0, p95: 120 },
    ]);
  });

  it("counts 5xx and failed messages as failed, not a 404", () => {
    const rows = parseRequests(
      table(
        ["timestamp", "name", "resultCode", "duration", "success", "operation_Id"],
        [
          ["t1", "GET /a", "500", "12", "False", "o1"],
          ["t2", "GET /b", "404", "3", "False", "o2"],
          ["t3", "ServiceBusProcessor.ProcessMessage", "0", "40", "False", "o3"],
          ["t4", "GET /c", "200", "5", "True", "o4"],
        ],
      ),
    );
    expect(rows.map((r) => r.failed)).toEqual([true, false, true, false]);
    expect(rows[0]).toMatchObject({ ms: 12, operationId: "o1", sender: "" });
  });
});
