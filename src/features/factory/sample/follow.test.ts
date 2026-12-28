import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FollowEvent } from "../follow/types";
import { setNow } from "../shared/format";
import { newestSteps, sampleFollow, tellNext, tellSteps } from "./follow";
import { at } from "./people";

beforeEach(() => setNow(at("15:06")));
afterEach(() => {
  setNow(null);
  tellSteps({});
});

const all = async (task: number | null) => (await sampleFollow.steps(task, null, 500)).steps;

describe("the story of ORD-733", () => {
  it("goes from the Builder to the Reviewer in one list", async () => {
    tellSteps({ 52: 14 });
    const steps = await all(52);
    expect(steps.map((s) => s.id)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    const members = steps.map((s) => s.member).filter((m, i, list) => m !== list[i - 1]);
    expect(members).toEqual(["Builder-5", "Committer", "Tester-2", "Builder-5", "Tester-2", "Reviewer-1"]);
    expect(steps.at(-1)!.startedMs).toBe(at("15:05"));
  });

  it("stands at a step that runs, a minute old, wherever it is told to", async () => {
    tellSteps({ 52: 7 });
    const steps = await all(52);
    expect(steps.at(-1)).toMatchObject({ endedMs: null, tests: { passed: 41, total: 63 }, startedMs: at("15:05") });
    expect(steps.slice(0, -1).every((s) => s.endedMs !== null)).toBe(true);
  });

  it("has diffs whose lines are those that are counted", async () => {
    tellSteps({ 52: 14 });
    for (const step of (await all(52)).filter((s) => s.kind === "edit")) {
      // oxlint-disable-next-line no-await-in-loop -- one diff after the other
      const { diff } = await sampleFollow.step(52, step.id);
      const lines = diff!.split("\n").slice(3);
      expect(lines.filter((l) => l.startsWith("+"))).toHaveLength(step.added!);
      expect(lines.filter((l) => l.startsWith("-"))).toHaveLength(step.removed!);
      const [, before, after] = /@@ -\d+,(\d+) \+\d+,(\d+) @@/.exec(diff!)!;
      const kept = lines.filter((l) => l.startsWith(" ")).length;
      expect([Number(before), Number(after)]).toEqual([kept + step.removed!, kept + step.added!]);
    }
  });
});

it("tells who follows of the next step, and ends the one before", () => {
  const told: FollowEvent[] = [];
  void sampleFollow.follow({ type: "task", task: 52 }, 1, (e) => told.push(e));
  expect(told).toMatchObject([{ type: "steps", page: { total: 5, more: false } }]);
  expect(tellNext()).toBe(true);
  expect(told.slice(1)).toMatchObject([
    { type: "step", step: { id: 5, end: "done" } },
    { type: "step", step: { id: 6, endedMs: null } },
  ]);
  sampleFollow.cancel(1);
  tellNext();
  expect(told).toHaveLength(3);
});

it("ends when it is cancelled", async () => {
  const ended = vi.fn();
  const following = sampleFollow.follow({ type: "lead" }, 2, () => {}).then(ended);
  sampleFollow.cancel(2);
  await following;
  expect(ended).toHaveBeenCalled();
});

it("has the newest step of everybody at work", () => {
  expect(newestSteps().map((s) => s.task)).toEqual([52, 49, 48, 45, 44, 50, 43, null]);
});

it("draws what the Tester's browser showed", async () => {
  expect(await sampleFollow.picture(45, 1)).toMatchObject({ mime: "image/svg+xml" });
  expect(await sampleFollow.picture(52, 1)).toBeNull();
});
