import { describe, expect, it } from "vitest";
import { count, isoDuration, isoDurationMs, latency, leftUntil, money, percent, rate, timeOf } from "./numbers";

describe("percent", () => {
  it("keeps the places a small share needs not to read as 0", () => {
    expect(percent(0)).toBe("0%");
    expect(percent(0.031)).toBe("3.1%");
    expect(percent(0.03)).toBe("3%");
    expect(percent(0.0002)).toBe("0.02%");
    expect(percent(0.00001)).toBe("<0.01%");
    expect(percent(0.4567)).toBe("46%");
  });

  it("says 0% for what is not a share", () => {
    expect(percent(Number.NaN)).toBe("0%");
    expect(percent(-1)).toBe("0%");
  });
});

describe("rate and latency", () => {
  it("writes requests a minute in thousands from 1000", () => {
    expect(rate(0)).toBe("0/min");
    expect(rate(2.5)).toBe("2.5/min");
    expect(rate(38.4)).toBe("38/min");
    expect(rate(2400)).toBe("2.4k/min");
  });

  it("writes a response time in seconds from one", () => {
    expect(latency(180.4)).toBe("180 ms");
    expect(latency(1900)).toBe("1.9 s");
    expect(latency(2000)).toBe("2 s");
  });
});

describe("count and money", () => {
  it("groups thousands", () => {
    expect(count(1284)).toBe("1,284");
  });

  it("writes whole units from 100 and cents below", () => {
    expect(money(3912.4, "USD")).toBe("$3,912");
    expect(money(9.4, "USD")).toBe("$9.40");
  });

  it("falls back to the code for a currency Intl does not know", () => {
    expect(money(12, "NOT-A-CODE")).toBe("12.00 NOT-A-CODE");
  });
});

describe("times", () => {
  it("reads RFC 3339, and nothing else", () => {
    expect(timeOf("2026-12-26T10:41:00Z")).toBe(Date.UTC(2026, 11, 26, 10, 41));
    expect(timeOf("")).toBeNull();
    expect(timeOf(null)).toBeNull();
    expect(timeOf("yesterday")).toBeNull();
  });

  it("reads ISO 8601 durations", () => {
    expect(isoDurationMs("PT5M")).toBe(5 * 60_000);
    expect(isoDurationMs("PT1H30M")).toBe(90 * 60_000);
    expect(isoDurationMs("P1D")).toBe(24 * 3_600_000);
    expect(isoDurationMs("PT")).toBeNull();
    expect(isoDurationMs("5 minutes")).toBeNull();
    expect(isoDuration("PT5M")).toBe("5 min");
    expect(isoDuration("PT1H")).toBe("1 h");
    expect(isoDuration("every now and then")).toBe("every now and then");
  });

  it("counts the time left, never below 0", () => {
    const now = Date.UTC(2026, 11, 26, 10, 0);
    expect(leftUntil("2026-12-26T10:30:00Z", now)).toBe(30 * 60_000);
    expect(leftUntil("2026-12-26T09:00:00Z", now)).toBe(0);
    expect(leftUntil(null, now)).toBeNull();
  });
});
