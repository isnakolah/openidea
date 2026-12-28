import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AWAY, FOLLOWING } from "./followState";
import { holdStep, lookAway, resetFollow, switchOff, useFollow } from "./followStore";
import type { Step } from "./steps";

describe("follow store", () => {
  beforeEach(() => useFollow.setState({ on: true, follow: FOLLOWING }));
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

  it("is off in a new window", () => {
    resetFollow();
    expect(useFollow.getState()).toMatchObject({ on: false, follow: AWAY, open: false });
  });

  it("closes a step that was only looked at when the user moves on", () => {
    useFollow.setState({ on: false, held: true, open: true, steps, at: "a", active: true });
    lookAway("b.ts");
    expect(useFollow.getState()).toMatchObject({ open: false, held: false, follow: AWAY, opened: null });
  });

  it("takes the steps away when it is switched off, but not from a Live view", () => {
    useFollow.setState({ task: "t", open: true, steps, at: "a", active: true });
    switchOff();
    expect(useFollow.getState()).toMatchObject({ on: false, open: false, follow: AWAY, at: "a" });
    useFollow.setState({ on: true, open: true, follow: FOLLOWING, inPlace: "t" });
    switchOff();
    expect(useFollow.getState()).toMatchObject({ on: false, open: true, follow: FOLLOWING });
  });
});
