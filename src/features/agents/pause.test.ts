import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";

const mocks = vi.hoisted(() => ({
  setPaused: vi.fn(async () => ({ status: "ok", data: null })),
  step: vi.fn(async () => ({ status: "ok", data: null })),
}));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return { ...actual, commands: { ...actual.commands, agentSetPaused: mocks.setPaused, agentStep: mocks.step } };
});
import { useFollow, resetFollow } from "./follow/followStore";
import { applyPauseState, canPause, isPaused, pauseActions, pauseTarget, togglePause, usePause } from "./pause";
import { useAgents } from "./store";

const task = (patch: Partial<AgentTask> = {}) =>
  ({ id: "t1", status: "running", provider: "claude", toolProfile: "workbench", title: "Task", ...patch }) as AgentTask;

beforeEach(() => {
  vi.clearAllMocks();
  usePause.setState({ states: new Map() });
  useAgents.setState({ tasks: new Map([["t1", task()]]), docked: null });
  useFollow.setState({ task: "t1" });
});
afterEach(() => resetFollow());

describe("Pause and Step", () => {
  it("keeps the paused sessions from the host's events", () => {
    applyPauseState({ taskId: "t1", paused: true, held: null });
    expect(isPaused("t1")).toBe(true);
    const held = { tool: "run_command", title: "Run make", toolUseId: "toolu_1", surface: "run", expired: false };
    applyPauseState({ taskId: "t1", paused: true, held });
    expect(usePause.getState().states.get("t1")?.held).toEqual(held);
    applyPauseState({ taskId: "t1", paused: false, held: null });
    expect(usePause.getState().states.has("t1")).toBe(false);
  });

  it("applies to sessions that work through the IDE only", () => {
    expect(canPause(task())).toBe(true);
    expect(canPause(task({ toolProfile: "native" }))).toBe(false);
    expect(canPause(task({ status: "archived" }))).toBe(false);
    useAgents.setState({ tasks: new Map([["t1", task({ toolProfile: "native" })]]) });
    expect(pauseTarget()).toBeUndefined();
  });

  it("pauses the followed session while it works, and resumes it", () => {
    expect(pauseTarget()?.id).toBe("t1");
    togglePause();
    expect(mocks.setPaused).toHaveBeenCalledWith("t1", true);
    applyPauseState({ taskId: "t1", paused: true, held: null });
    togglePause();
    expect(mocks.setPaused).toHaveBeenLastCalledWith("t1", false);
    // An idle session that isn't paused has nothing to pause.
    vi.clearAllMocks();
    usePause.setState({ states: new Map() });
    useAgents.setState({ tasks: new Map([["t1", task({ status: "ready" })]]) });
    togglePause();
    expect(mocks.setPaused).not.toHaveBeenCalled();
  });

  it("steps only a paused session", async () => {
    const step = pauseActions.find((a) => a.id === "agents.stepAgent")!;
    expect(step.enabled?.({} as never)).toBe(false);
    applyPauseState({ taskId: "t1", paused: true, held: null });
    expect(step.enabled?.({} as never)).toBe(true);
    await step.run({} as never);
    expect(mocks.step).toHaveBeenCalledWith("t1");
  });
});
