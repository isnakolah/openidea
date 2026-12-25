import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPace, STOOD_MS } from "./pace";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("shows only the newest of five steps in a second, once the last one has stood", () => {
  const show = vi.fn();
  const pace = createPace(show, () => false);
  pace.put(1);
  for (const id of [2, 3, 4, 5, 6]) {
    vi.advanceTimersByTime(200);
    pace.offer(id);
  }
  vi.advanceTimersByTime(STOOD_MS - 1_000 - 1);
  expect(show.mock.calls).toEqual([[1]]);
  vi.advanceTimersByTime(1);
  expect(show.mock.calls).toEqual([[1], [6]]);
});

it("shows a step at once when the last one has stood long enough", () => {
  const show = vi.fn();
  const pace = createPace(show, () => false);
  pace.put(1);
  vi.advanceTimersByTime(STOOD_MS);
  pace.offer(2);
  expect(show).toHaveBeenLastCalledWith(2);
});

it("shows nothing while the window is hidden, and the newest when it is seen again", () => {
  const show = vi.fn();
  let hidden = true;
  const pace = createPace(show, () => hidden);
  pace.offer(1);
  pace.offer(2);
  vi.advanceTimersByTime(60_000);
  expect(show).not.toHaveBeenCalled();
  hidden = false;
  pace.wake();
  expect(show.mock.calls).toEqual([[2]]);
});

it("shows nothing any more once it is stopped", () => {
  const show = vi.fn();
  const pace = createPace(show, () => false);
  pace.put(1);
  pace.offer(2);
  pace.stop();
  vi.advanceTimersByTime(60_000);
  pace.wake();
  expect(show.mock.calls).toEqual([[1]]);
});
