import { afterEach, describe, expect, it } from "vitest";
import { FOLLOWING, onInput, onPause, onResume, onToggle } from "./followState";
import { noteUserInput, pauseFollow, resetFollow, toggleFollow, useFollow } from "./followStore";

describe("follow state", () => {
  it("pauses at once on input and stays paused until resumed", () => {
    const paused = onInput(FOLLOWING, 1_000);
    expect(paused).toEqual({ mode: "paused", by: "input", lastInput: 1_000 });
    expect(onInput(paused, 60_000)).toBe(paused);
    expect(onResume()).toEqual(FOLLOWING);
  });

  it("stays paused after Pause until resumed, whatever the input", () => {
    const paused = onPause(FOLLOWING, 0);
    expect(onInput(paused, 5)).toBe(paused);
    expect(onResume()).toEqual(FOLLOWING);
  });

  it("Take Over after input is the user's pause", () => {
    expect(onPause(onInput(FOLLOWING, 0), 3)).toEqual({ mode: "paused", by: "user", lastInput: 3 });
  });

  it("toggles between following and paused", () => {
    const paused = onToggle(FOLLOWING, 7);
    expect(paused).toEqual({ mode: "paused", by: "user", lastInput: 7 });
    expect(onToggle(paused, 8)).toEqual(FOLLOWING);
    expect(onToggle(onInput(FOLLOWING, 0), 8)).toEqual(FOLLOWING);
  });
});

describe("follow store", () => {
  afterEach(resetFollow);

  it("ignores input while the followed agent is idle", () => {
    noteUserInput(1);
    expect(useFollow.getState().follow).toEqual(FOLLOWING);
  });

  it("pauses on input while the agent works, and stays paused", () => {
    useFollow.setState({ active: true });
    noteUserInput(1_000);
    expect(useFollow.getState().follow.mode).toBe("paused");
    useFollow.setState({ active: false });
    noteUserInput(100_000);
    expect(useFollow.getState().follow.mode).toBe("paused");
  });

  it("toggles with the action and pauses with the button", () => {
    toggleFollow(1);
    expect(useFollow.getState().follow.mode).toBe("paused");
    toggleFollow(2);
    expect(useFollow.getState().follow).toEqual(FOLLOWING);
    pauseFollow(3);
    expect(useFollow.getState().follow.mode).toBe("paused");
  });
});
