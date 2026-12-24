import { describe, expect, it } from "vitest";
import { besideLead } from "./lead";
import { lateFailed, lateInReview, taskPageScenes } from "./scenes/taskPage";
import { usedFlowScenes } from "./usage";

const pages = { ...taskPageScenes, lateFailed, lateInReview, ...usedFlowScenes };
const scenes = besideLead(pages, Object.keys(pages));

describe("the pages beside the Lead's window", () => {
  it.each(Object.keys(scenes))("%s has nobody idle beside what is being built and tested", (name) => {
    const { cards, members } = scenes[name]!().factory!;
    for (const [role, state] of [
      ["builder", "building"],
      ["tester", "testing"],
    ] as const) {
      if (!cards.some((c) => c.state === state)) continue;
      const team = members.filter((m) => m.role === role);
      expect(team.map((m) => m.state)).not.toContain("idle");
      // One of a role is called by the role alone.
      expect(team).toHaveLength(1);
    }
  });

  it("says in the Flows view what the task has used", () => {
    expect(scenes.Flow!().tasks![52]!.usage).toBeTruthy();
    expect(scenes.FlowLight!().tasks![52]!.usage).toBeTruthy();
  });
});
