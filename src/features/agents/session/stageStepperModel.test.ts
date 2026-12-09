import { describe, expect, it } from "vitest";
import { stepperModel } from "./stageStepperModel";

const stages = ["ticket", "plan", "build", "prereview", "pr", "review"].map((id) => ({ id, label: id }));
const states = (current: string | null, round = 1) => stepperModel(stages, current, round).map((s) => s.state);

describe("stepperModel", () => {
  it("marks the stages before the current one done and the rest to come", () => {
    expect(states("plan")).toEqual(["done", "current", "upcoming", "upcoming", "upcoming", "upcoming"]);
    expect(states("review")).toEqual(["done", "done", "done", "done", "done", "current"]);
  });

  it("shows every stage to come without a current stage, or with an unknown one", () => {
    expect(states(null)).toEqual(Array(6).fill("upcoming"));
    expect(states("ship")).toEqual(Array(6).fill("upcoming"));
  });

  it("marks review as the stage the work returns to in round 2 and on", () => {
    expect(states("build", 2)).toEqual(["done", "done", "current", "upcoming", "done", "back"]);
    expect(states("review", 2)).toEqual(["done", "done", "done", "done", "done", "current"]);
  });
});

describe("a merged session", () => {
  it("has every stage done", () => {
    const stages = [
      { id: "pr", label: "PR" },
      { id: "merge", label: "Merge" },
    ];
    expect(stepperModel(stages, "pr", 2, true).map((s) => s.state)).toEqual(["done", "done"]);
  });
});
