import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { REST_MS, useWalk } from "./walk";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ROWS = ["a", "b", "c", "d"];

function walk() {
  const seen: number[] = [];
  const hook = renderHook(
    (at: { rows: string[]; index: number }) => {
      const [drawn, step] = useWalk(at);
      if (seen.at(-1) !== drawn.index) seen.push(drawn.index);
      return step;
    },
    { initialProps: { rows: ROWS, index: 0 } },
  );
  const go = (index: number, rows = ROWS) => {
    act(() => hook.result.current());
    hook.rerender({ rows, index });
  };
  return { ...hook, seen, go };
}

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("shows each file at once when there is a rest between them", () => {
  const { seen, go } = walk();
  go(1);
  expect(seen).toEqual([0, 1]);
  wait(REST_MS);
  go(2);
  expect(seen).toEqual([0, 1, 2]);
});

it("shows the first and the last file of a held key, not those between", () => {
  const { seen, go } = walk();
  for (const index of [1, 2, 3]) {
    go(index);
    wait(REST_MS / 3);
  }
  expect(seen).toEqual([0, 1]);
  wait(REST_MS);
  expect(seen).toEqual([0, 1, 3]);
});

it("never keeps a file of rows that changed", () => {
  const { seen, go } = walk();
  go(1);
  go(2);
  go(3, [...ROWS]);
  expect(seen).toEqual([0, 1, 3]);
});

it("follows what did not come from the list at once", () => {
  const { seen, rerender } = walk();
  rerender({ rows: ROWS, index: 1 });
  rerender({ rows: ROWS, index: 2 });
  expect(seen).toEqual([0, 1, 2]);
});
