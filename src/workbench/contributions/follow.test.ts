import { afterEach, expect, it } from "vitest";
import { follower, provideWindowFollow, registerFollower, windowFollows, type Follower } from "./follow";

const one = (id: string, takes: boolean): Follower => ({
  id,
  takes: () => takes,
  toggled: () => false,
  toggle: () => {},
  turn: () => {},
  pause: { enabled: () => false, toggled: () => false, run: () => {} },
});

let disposers: (() => void)[] = [];
afterEach(() => {
  disposers.forEach((d) => d());
  disposers = [];
});

it("gives the key to the first that takes it", () => {
  expect(follower()).toBeNull();
  disposers = [one("a", false), one("b", true), one("c", true)].map(registerFollower);
  expect(follower()?.id).toBe("b");
  disposers[1]!();
  expect(follower()?.id).toBe("c");
});

it("asks whether the window's own agent has something to follow", () => {
  expect(windowFollows()).toBe(false);
  const first = provideWindowFollow(() => true);
  expect(windowFollows()).toBe(true);
  disposers = [provideWindowFollow(() => false)];
  first();
  expect(windowFollows()).toBe(false);
});
