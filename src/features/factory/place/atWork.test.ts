import { expect, it } from "vitest";
import { member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { atWork } from "./atWork";

const folder = "/dev/orders.worktrees/CRT-733";
const late = card(52, { title: "Refuse orders after closing", state: "building", ticket: "CRT-733" });
const factory = (state: "working" | "paused" | "idle" | "gone") => ({
  ...tableForTwo,
  cards: [late],
  setAside: [],
  members: [member("builder", 1, { task: 52, worktree: folder, state })],
});

it("names who works in a worktree and on what, also while it is paused", () => {
  for (const state of ["working", "paused"] as const)
    expect(atWork(factory(state))).toEqual([{ folder, name: "Builder 1", task: "CRT-733" }]);
});

it("names nobody who has left or has nothing to do, and nobody without a factory", () => {
  expect(atWork(factory("idle"))).toEqual([]);
  expect(atWork(factory("gone"))).toEqual([]);
  expect(atWork(null)).toEqual([]);
});
