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
