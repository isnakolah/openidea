import { describe, expect, it } from "vitest";
import type { AzLogLine } from "@/platform/ipc";
import { appendRing, isError, lineText, newLines, passes, shortReplica } from "./logLines";

const line = (over: Partial<AzLogLine> = {}): AzLogLine => ({
  at: "2026-12-27T10:58:04Z",
  source: "console",
  revision: "ca-api--r7",
  replica: "ca-api--r7-5d9f-abc",
  container: "api",
  stream: "stdout",
  level: "",
  message: "GET /health 200",
  ...over,
});

describe("the ring of lines", () => {
  it("keeps the newest lines up to its cap", () => {
    expect(appendRing([1, 2, 3], [4, 5], 4)).toEqual([2, 3, 4, 5]);
    expect(appendRing([1], [2, 3, 4, 5, 6], 3)).toEqual([4, 5, 6]);
    const ring = [1, 2];
    expect(appendRing(ring, [3], 5)).toEqual([1, 2, 3]);
    expect(ring).toEqual([1, 2]);
  });

  it("drops lines a batch repeats", () => {
    const a = line({ message: "a" });
    const b = line({ message: "b" });
    expect(newLines([a], [a, b])).toEqual([b]);
    expect(newLines([], [a])).toEqual([a]);
  });
});

describe("filtering", () => {
  const all = { text: "", console: true, system: true };

  it("lets through lines with every word, by source", () => {
    expect(passes(line(), all)).toBe(true);
    expect(passes(line(), { ...all, text: "health 200" })).toBe(true);
    expect(passes(line(), { ...all, text: "HEALTH 500" })).toBe(false);
    expect(passes(line(), { ...all, text: "5d9f" })).toBe(true);
    expect(passes(line({ source: "system" }), { ...all, system: false })).toBe(false);
    expect(passes(line(), { ...all, console: false })).toBe(false);
  });
});

describe("a line as shown", () => {
  it("writes the time, the replica and the message", () => {
    const text = lineText(line(), true);
    expect(text).toMatch(/^\d\d:\d\d:\d\d {2}5d9f-abc {2}GET \/health 200$/);
    expect(lineText(line(), false)).not.toContain("5d9f");
  });

  it("marks a system line with its level", () => {
    const text = lineText(line({ source: "system", level: "warn", message: "Probe failed" }), false);
    expect(text).toContain("WARN [system]  Probe failed");
  });

  it("shortens a replica by its revision", () => {
    expect(shortReplica("ca-api--r7-5d9f-abc", "ca-api--r7")).toBe("5d9f-abc");
    expect(shortReplica("other", "ca-api--r7")).toBe("other");
  });

  it("tells errors", () => {
    expect(isError(line({ message: "Unhandled exception: NullReferenceException" }))).toBe(true);
    expect(isError(line({ message: "fail: Microsoft.Hosting[0]" }))).toBe(true);
    expect(isError(line({ message: "All is well" }))).toBe(false);
    expect(isError(line({ source: "system", level: "error", message: "x" }))).toBe(true);
    expect(isError(line({ source: "system", level: "info", message: "error in name only" }))).toBe(false);
  });
});
