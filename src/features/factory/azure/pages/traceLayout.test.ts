import { describe, expect, it } from "vitest";
import type { AzSpan, AzTrace } from "@/platform/ipc";
import { MIN_BAR, operationIdOf, rootRequest, spanFailed, ticksOf, traceSummary, waterfall } from "./traceLayout";

const span = (over: Partial<AzSpan> & Pick<AzSpan, "id">): AzSpan => ({
  parentId: null,
  kind: "dependency",
  name: "call",
  role: "ca-shop-api",
  target: null,
  startMs: 0,
  durationMs: 0,
  success: true,
  resultCode: null,
  detail: null,
  timestamp: "2026-12-26T10:46:12Z",
  ...over,
});

const request = span({
  id: "req",
  kind: "request",
  name: "GET /certificates",
  durationMs: 2000,
  resultCode: "500",
  success: false,
});
const sql = span({
  id: "sql",
  parentId: "req",
  name: "SELECT certificates",
  target: "ordersdb",
  startMs: 100,
  durationMs: 1600,
});
const config = span({ id: "cfg", parentId: "req", name: "GET appconfig", target: "appcs", startMs: 20, durationMs: 1 });
const thrown = span({
  id: "ex",
  parentId: "req",
  kind: "exception",
  name: "NullReferenceException",
  startMs: 1760,
  success: false,
  detail: "Object reference not set",
});
const nested = span({ id: "deep", parentId: "sql", name: "connect", startMs: 100, durationMs: 50 });

describe("waterfall", () => {
  it("puts callers before what they called, each level in time order", () => {
    const { rows, totalMs } = waterfall([thrown, sql, nested, request, config]);
    expect(totalMs).toBe(2000);
    expect(rows.map((r) => [r.span.id, r.depth])).toEqual([
      ["req", 0],
      ["cfg", 1],
      ["sql", 1],
      ["deep", 2],
      ["ex", 1],
    ]);
  });

  it("draws bars by start and duration, never thinner than a sliver, and exceptions as points", () => {
    const rows = waterfall([request, sql, config, thrown]).rows;
    const of = (id: string) => rows.find((r) => r.span.id === id)!;
    expect(of("req")).toMatchObject({ left: 0, width: 100, point: false });
    expect(of("sql")).toMatchObject({ left: 5, width: 80, point: false });
    expect(of("cfg").width).toBe(MIN_BAR);
    expect(of("ex")).toMatchObject({ left: 88, width: 0, point: true });
  });

  it("keeps spans whose parents loop or are missing", () => {
    const a = span({ id: "a", parentId: "b", startMs: 0, durationMs: 10 });
    const b = span({ id: "b", parentId: "a", startMs: 5, durationMs: 10 });
    const orphan = span({ id: "o", parentId: "gone", startMs: 2, durationMs: 1 });
    const ids = waterfall([a, b, orphan]).rows.map((r) => r.span.id);
    expect(ids.sort()).toEqual(["a", "b", "o"]);
  });

  it("marks the axis at round steps", () => {
    expect(ticksOf(1920)).toEqual([0, 500, 1000, 1500]);
    expect(ticksOf(80)).toEqual([0, 20, 40, 60, 80]);
    expect(ticksOf(0)).toEqual([0]);
  });
});

describe("requests", () => {
  it("reads the operation id from what is pasted", () => {
    expect(operationIdOf(" 4bf92f3577b34da6a3ce929d0e0e4736 ")).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(operationIdOf("00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01")).toBe(
      "4bf92f3577b34da6a3ce929d0e0e4736",
    );
    expect(operationIdOf("|abc123.def.")).toBe("abc123");
    expect(operationIdOf("'abc'")).toBe("abc");
    expect(operationIdOf("not an id; drop table")).toBeNull();
    expect(operationIdOf("")).toBeNull();
  });

  it("finds the request the operation began with, and what failed", () => {
    const trace = { spans: [sql, request] };
    expect(rootRequest(trace)?.id).toBe("req");
    expect(rootRequest({ spans: [sql] })).toBeNull();
    expect(spanFailed(request)).toBe(true);
    expect(spanFailed(sql)).toBe(false);
    expect(spanFailed({ kind: "request", success: null, resultCode: "404" })).toBe(true);
    expect(spanFailed(thrown)).toBe(true);
  });

  it("says the request in a few sentences for the Lead", () => {
    const trace: AzTrace = { operationId: "op-1", startedAt: "", spans: [request, sql, thrown] };
    const text = traceSummary(trace, "Nonprod");
    expect(text).toContain("GET /certificates answered 500 in 2 s on ca-shop-api in Nonprod");
    expect(text).toContain("Exception NullReferenceException on ca-shop-api: Object reference not set");
    expect(text).toContain("The slowest call was SELECT certificates to ordersdb: 1.6 s.");
    expect(text).toContain("Operation id: op-1");
  });
});
