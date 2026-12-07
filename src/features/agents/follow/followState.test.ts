import { afterEach, describe, expect, it } from "vitest";
import { FOLLOWING, IDLE_RESUME_MS, onInput, onPause, onResume, onTick, onToggle } from "./followState";
import { noteUserInput, pauseFollow, resetFollow, tickFollow, toggleFollow, useFollow } from "./followStore";

describe("follow state", () => {
  it("pauses at once on input and resumes after the idle time", () => {
    const paused = onInput(FOLLOWING, 1_000);
    expect(paused).toEqual({ mode: "paused", by: "input", lastInput: 1_000 });
    expect(onTick(paused, 1_000 + IDLE_RESUME_MS - 1)).toBe(paused);
    expect(onTick(paused, 1_000 + IDLE_RESUME_MS)).toEqual(FOLLOWING);
  });

  it("restarts the idle time on more input", () => {
    const later = onInput(onInput(FOLLOWING, 1_000), 15_000);
    expect(onTick(later, 1_000 + IDLE_RESUME_MS)).toBe(later);
    expect(onTick(later, 15_000 + IDLE_RESUME_MS)).toEqual(FOLLOWING);
  });

  it("stays paused after Pause until resumed, whatever the input", () => {
    const paused = onPause(FOLLOWING, 0);
    expect(onInput(paused, 5)).toBe(paused);
    expect(onTick(paused, 10 * IDLE_RESUME_MS)).toBe(paused);
    expect(onResume()).toEqual(FOLLOWING);
  });

  it("Pause after input keeps it paused for good", () => {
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

  it("pauses on input while the agent works, and resumes when idle", () => {
    useFollow.setState({ active: true });
    noteUserInput(1_000);
    expect(useFollow.getState().follow.mode).toBe("paused");
    tickFollow(1_000 + IDLE_RESUME_MS);
    expect(useFollow.getState().follow).toEqual(FOLLOWING);
  });

  it("toggles with the action and pauses with the button", () => {
    toggleFollow(1);
    expect(useFollow.getState().follow.mode).toBe("paused");
    toggleFollow(2);
    expect(useFollow.getState().follow).toEqual(FOLLOWING);
    pauseFollow(3);
    tickFollow(3 + 10 * IDLE_RESUME_MS);
    expect(useFollow.getState().follow.mode).toBe("paused");
  });
});
