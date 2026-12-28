import { afterEach, describe, expect, it, vi } from "vitest";
import { NOW, plantClock, plantSeed, seedOf } from "./seed.ts";

const random = Math.random;
const own = { getRandomValues: crypto.getRandomValues, randomUUID: crypto.randomUUID };

afterEach(() => {
  Math.random = random;
  for (const [name, value] of Object.entries(own)) Object.defineProperty(crypto, name, { configurable: true, value });
  vi.restoreAllMocks();
});

/** What a page would draw that uses all three. */
function chance(id: string) {
  plantSeed(seedOf(id));
  return [Math.random(), crypto.randomUUID(), ...crypto.getRandomValues(new Uint8Array(4)), Math.random()];
}

it("starts the same screen from the same place, and another one elsewhere", () => {
  const first = chance("work-board/bar/usual");
  expect(chance("work-board/bar/usual")).toEqual(first);
  expect(chance("work-board/bar/paused")).not.toEqual(first);
});

it("gives numbers from 0 to 1 that spread, and ids that are samples for certain", () => {
  plantSeed(seedOf("a/b"));
  const numbers = Array.from({ length: 1000 }, () => Math.random());
  expect(numbers.every((n) => n >= 0 && n < 1)).toBe(true);
  expect(numbers.reduce((a, b) => a + b) / 1000).toBeCloseTo(0.5, 1);
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
  expect(new Set(ids).size).toBe(100);
  for (const id of ids) expect(id).toMatch(/^a0000000-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it("fills any kind of array and hands it back", () => {
  plantSeed(1);
  const wide = new Uint32Array(8);
  expect(crypto.getRandomValues(wide)).toBe(wide);
  expect(wide.some((n) => n > 0xffff)).toBe(true);
});

it("works from its text alone, because only that goes to the page", () => {
  plantSeed(7);
  const here = [Math.random(), Math.random()];
  // oxlint-disable-next-line no-new-func -- this is how a page runs it
  new Function("seed", `(${plantSeed.toString()})(seed)`)(7);
  expect([Math.random(), Math.random()]).toEqual(here);
});

describe("the page's clock", () => {
  const Real = Date;
  afterEach(() => {
    Real.prototype.constructor = Real;
    globalThis.Date = Real;
    vi.useRealTimers();
  });
  const run = () => {
    // Only its text goes to the page.
    // oxlint-disable-next-line no-new-func -- this is how a page runs it
    new Function("start", `(${plantClock.toString()})(start)`)(NOW);
  };

  it("begins at the moment asked for, and runs on", () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 28) });
    const Faked = Date;
    run();
    expect(Date.now()).toBe(NOW);
    expect(new Date().toISOString()).toBe("2026-01-15T10:00:00.000Z");
    expect(Date()).toBe(new Faked(NOW).toString());
    vi.advanceTimersByTime(90_000);
    expect(new Date().toISOString()).toBe("2026-01-15T10:01:30.000Z");
    Faked.prototype.constructor = Faked;
  });

  it("leaves a time the page names, and what a date is", () => {
    run();
    expect(new Date("2026-02-03T00:00:00Z").getUTCDate()).toBe(3);
    expect(new Date(2026, 1, 3).getMonth()).toBe(1);
    expect(Date.UTC(2026, 0, 15, 10)).toBe(NOW);
    expect(new Date()).toBeInstanceOf(Date);
    expect(new Date().constructor).toBe(Date);
    class Day extends Date {}
    expect(new Day()).toBeInstanceOf(Day);
    expect(new Day().getUTCFullYear()).toBe(2026);
  });
});
