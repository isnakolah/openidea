import { describe, expect, it } from "vitest";
import type { AzCostItem } from "@/platform/ipc";
import { costChart, costShares, dayMs, isoDay, niceTicks } from "./costBars";

describe("niceTicks", () => {
  it("steps in round numbers from 0 to just above the top", () => {
    expect(niceTicks(140)).toEqual([0, 50, 100, 150]);
    expect(niceTicks(180)).toEqual([0, 50, 100, 150, 200]);
    expect(niceTicks(9)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
  });

  it("still has an axis without any cost", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});

describe("days", () => {
  it("writes and reads a local day", () => {
    const ms = new Date(2026, 11, 26, 10, 58).getTime();
    expect(isoDay(ms)).toBe("2026-12-26");
    expect(dayMs("2026-12-26")).toBe(new Date(2026, 11, 26).getTime());
    expect(dayMs("26 Dec")).toBeNull();
  });
});

describe("costChart", () => {
  const daily = [
    { date: "2026-12-01", amount: 100 },
    { date: "2026-12-02", amount: 140 },
    { date: "2026-12-03", amount: 120 },
    { date: "2026-12-04", amount: 30 },
  ];

  it("marks today as not complete and leaves it out of the average", () => {
    const chart = costChart(daily, "2026-12-04");
    expect(chart.average).toBe(120);
    expect(chart.bars.map((b) => b.partial)).toEqual([false, false, false, true]);
    expect(chart.ticks).toEqual([0, 50, 100, 150]);
    expect(chart.bars[1]!.height).toBeCloseTo(140 / 150);
  });

  it("names the first, every fifth and the last day on the axis", () => {
    const month = Array.from({ length: 12 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
      amount: 10,
    }));
    const chart = costChart(month, "2026-12-31");
    expect(chart.bars.filter((b) => b.labelled).map((b) => b.day)).toEqual([1, 5, 10, 12]);
  });

  it("has no average without a complete day", () => {
    expect(costChart([{ date: "2026-12-01", amount: 5 }], "2026-12-01").average).toBeNull();
    expect(costChart([], "2026-12-01")).toMatchObject({ bars: [], average: null });
  });
});

describe("costShares", () => {
  const item = (name: string, amount: number): AzCostItem => ({ name, id: name, kind: "other", amount });

  it("puts the most expensive first, with its share and its length against the largest", () => {
    const shares = costShares([item("Redis", 50), item("Container Apps", 150), item("DNS", 0)]);
    expect(shares.map((s) => s.name)).toEqual(["Container Apps", "Redis", "DNS"]);
    expect(shares[0]).toMatchObject({ share: 0.75, length: 1 });
    expect(shares[1]).toMatchObject({ share: 0.25 });
    expect(shares[1]!.length).toBeCloseTo(1 / 3);
    expect(shares[2]).toMatchObject({ share: 0, length: 0 });
  });

  it("has no shares of nothing", () => {
    expect(costShares([item("Free", 0)])[0]).toMatchObject({ share: 0, length: 0 });
  });
});
