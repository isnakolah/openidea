import { afterEach, describe, expect, it } from "vitest";
import { AWAY, FOLLOWING } from "./followState";
import { holdStep, lookAway, resetFollow, useFollow } from "./followStore";
import type { Step } from "./steps";

describe("follow store", () => {
  afterEach(resetFollow);

  const steps = [{ id: "a" }, { id: "b" }] as Step[];

  it("holds the step being read, and never when the user turns the steps", () => {
    holdStep();
    expect(useFollow.getState().held).toBe(false);
    useFollow.setState({ open: true, steps, at: "a", active: true });
    holdStep();
    expect(useFollow.getState()).toMatchObject({ held: true, follow: FOLLOWING });
    useFollow.setState({ held: false, pace: "manual" });
    holdStep();
    expect(useFollow.getState().held).toBe(false);
    useFollow.setState({ pace: "read" });
  });

  it("keeps the place of a user who opened something else", () => {
    useFollow.setState({ open: true, steps, at: "a", active: true });
    lookAway("b.ts");
    expect(useFollow.getState()).toMatchObject({ at: "a", opened: "b.ts", open: true, follow: AWAY });
  });

  it("is over once everything was read and the user moves on", () => {
    useFollow.setState({ open: true, steps, at: "b", active: false });
    lookAway("b.ts");
    expect(useFollow.getState()).toMatchObject({ open: false, follow: FOLLOWING });
  });
});
