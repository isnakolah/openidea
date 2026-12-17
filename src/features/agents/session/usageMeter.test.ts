import { describe, expect, it } from "vitest";
import { contextBuckets, limitPace, roughDuration } from "./ContextMeter";

const HOUR = 3_600_000;

describe("limitPace", () => {
  it("puts the tick where an even pace would be and says when usage runs ahead of it", () => {
    const now = 1_000 * HOUR;
    // 4h into a 5-hour window (1h left), 88% used: ahead of the 80% an even pace would give.
    const pace = limitPace({ window: "five_hour", usedPercent: 88, resetsMs: now + HOUR }, now)!;
    expect(pace.pace).toBeCloseTo(80);
    expect(pace.state).toBe("ahead");
    // 88% in 4h is 22%/h: the last 12% go in about 33 minutes, 27 minutes before the reset.
    expect(Math.round(pace.runsOutInMs! / 60_000)).toBe(33);
    expect(Math.round(pace.beforeResetMs! / 60_000)).toBe(27);
  });

  it("says nothing about running out when the window lasts at this pace", () => {
    const now = 1_000 * HOUR;
    const pace = limitPace({ window: "five_hour", usedPercent: 30, resetsMs: now + 2 * HOUR }, now)!;
    expect(pace.state).toBe("under");
    expect(pace.runsOutInMs).toBeNull();
  });

  it("has no pace for a window of unknown length or without a reset time", () => {
    expect(limitPace({ window: "overage", usedPercent: 40, resetsMs: 5 }, 0)).toBeNull();
    expect(limitPace({ window: "five_hour", usedPercent: 40, resetsMs: null }, 0)).toBeNull();
  });
});

describe("roughDuration", () => {
  it("reads in minutes, then hours, then days", () => {
    expect(roughDuration(15 * 60_000)).toBe("15 min");
    expect(roughDuration(2 * HOUR + 40 * 60_000)).toBe("2h 40m");
    expect(roughDuration(72 * HOUR)).toBe("3d");
  });
});

describe("contextBuckets", () => {
  it("groups what fills the context into system, MCP, memory and conversation, leaving free space out", () => {
    expect(
      contextBuckets([
        { name: "System prompt", tokens: 3_000, kind: null },
        { name: "System tools", tokens: 12_000, kind: null },
        { name: "MCP tools", tokens: 9_000, kind: null },
        { name: "Memory files", tokens: 4_000, kind: null },
        { name: "Messages", tokens: 20_000, kind: null },
        { name: "Tool Results", tokens: 3_000, kind: null },
        { name: "Free space", tokens: 100_000, kind: null },
        { name: "Autocompact buffer", tokens: 33_000, kind: null },
      ]),
    ).toEqual([
      { bucket: "system", tokens: 15_000 },
      { bucket: "mcp", tokens: 9_000 },
      { bucket: "memory", tokens: 4_000 },
      { bucket: "conversation", tokens: 23_000 },
    ]);
  });
});
