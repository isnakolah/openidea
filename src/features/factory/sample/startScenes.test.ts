import { expect, it } from "vitest";
import { setupPageScenes } from "./scenes/setupPage";

it("two tasks that start together have a Builder and a worktree each", () => {
  const { cards, members } = setupPageScenes.SetupStartedTwo!().factory!;
  const begun = cards.filter((c) => c.state === "building" && c.people.length > 0);
  const at = members.filter((m) => m.state === "working" && m.role === "builder");
  expect(begun.map((c) => c.people)).toEqual([["Builder-1"], ["Builder-2"]]);
  expect(at.map((m) => m.task)).toEqual(begun.map((c) => c.id));
  expect(new Set(at.map((m) => m.worktree)).size).toBe(2);
});

it("says of each card that waits why, once: Next is its tag", () => {
  const { cards } = setupPageScenes.SetupStarted!().factory!;
  const next = cards.filter((c) => c.next);
  expect(next).toHaveLength(1);
  expect(next[0]!.line).toBe("Starts when a Builder is free");
});

it("has a plan that merges, one with nothing for the team, and one from an idea", () => {
  expect(setupPageScenes.SetupMerge!().setup!.delegation.landing).toEqual({ type: "merge" });
  expect(setupPageScenes.SetupNoTeam!().setup!.found.filter((f) => f.whose === "team")).toEqual([]);
  expect(setupPageScenes.SetupNewIdea!().setup!.idea).not.toBeNull();
});
