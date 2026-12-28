import { afterEach, expect, it, vi } from "vitest";
import {
  follower,
  leaveWindowFollow,
  provideWindowFollow,
  registerFollower,
  windowFollows,
  type Follower,
} from "./follow";

const one = (id: string, takes: boolean): Follower => ({
  id,
  takes: () => takes,
  toggled: () => false,
  toggle: () => {},
  turn: () => {},
  pause: { enabled: () => false, toggled: () => false, run: () => {} },
  works: () => false,
  choices: () => [],
  leave: () => {},
  takeOver: () => {},
  subscribe: () => () => {},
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

it("tells the window's own agent that somebody else is followed", () => {
  const leave = vi.fn();
  disposers = [provideWindowFollow(() => true, leave)];
  leaveWindowFollow();
  expect(leave).toHaveBeenCalledOnce();
});
