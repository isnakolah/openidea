import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { READ_BATCH_MS, READ_MAX_WAIT_MS, ReadBatcher } from "./readBatch";

describe("ReadBatcher", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows a lone read once no other follows within the batch time", () => {
    const shown: string[] = [];
    const reads = new ReadBatcher<string>((r) => shown.push(r));
    reads.push("a.ts", Date.now());
    vi.advanceTimersByTime(READ_BATCH_MS - 1);
    expect(shown).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(shown).toEqual(["a.ts"]);
  });

  it("shows only the last of reads faster than the batch time", () => {
    const shown: string[] = [];
    const reads = new ReadBatcher<string>((r) => shown.push(r));
    for (const path of ["a.ts", "b.ts", "c.ts"]) {
      reads.push(path, Date.now());
      vi.advanceTimersByTime(500);
    }
    vi.advanceTimersByTime(READ_BATCH_MS);
    expect(shown).toEqual(["c.ts"]);
  });

  it("still shows the latest read of a burst that never pauses", () => {
    const shown: string[] = [];
    const reads = new ReadBatcher<string>((r) => shown.push(r));
    for (let i = 0; i < 10; i++) {
      reads.push(`${i}.ts`, Date.now());
      vi.advanceTimersByTime(1_000);
    }
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThanOrEqual(Math.ceil(10_000 / READ_MAX_WAIT_MS));
  });

  it("drops the waiting read on cancel", () => {
    const shown: string[] = [];
    const reads = new ReadBatcher<string>((r) => shown.push(r));
    reads.push("a.ts", Date.now());
    expect(reads.waiting).toBe(true);
    reads.cancel();
    vi.advanceTimersByTime(READ_MAX_WAIT_MS);
    expect(shown).toEqual([]);
    expect(reads.waiting).toBe(false);
  });
});
