import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";

const mocks = vi.hoisted(() => ({
  setPaused: vi.fn(async () => ({ status: "ok", data: null })),
  step: vi.fn(async () => ({ status: "ok", data: null })),
  yours: vi.fn(async () => ({ status: "ok", data: null })),
}));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return {
    ...actual,
    commands: {
      ...actual.commands,
      agentSetPaused: mocks.setPaused,
      agentStep: mocks.step,
      agentSetYours: mocks.yours,
    },
  };
});
import { useYours } from "@/platform/yours";
import { useFollow, resetFollow } from "./follow/followStore";
import { claimFile, giveBackAll, handBackNote, leadActions, noteLedFile, shareYours, swapLead } from "./lead";
import { applyPauseState, canPause, isPaused, pauseTarget, usePause } from "./pause";
import { useAgents } from "./store";

const task = (patch: Partial<AgentTask> = {}) =>
  ({
    id: "t1",
    status: "running",
    provider: "claude",
    toolProfile: "workbench",
    title: "Task",
    cwd: "/p",
    ...patch,
  }) as AgentTask;

beforeEach(() => {
  vi.clearAllMocks();
  usePause.setState({ states: new Map() });
  useAgents.setState({ tasks: new Map([["t1", task()]]), docked: null });
  useFollow.setState({ task: "t1" });
});
afterEach(() => resetFollow());

describe("the lead", () => {
  it("keeps the paused sessions from the host's events", () => {
    applyPauseState({ taskId: "t1", paused: true, held: null });
    expect(isPaused("t1")).toBe(true);
    const held = {
      tool: "run_command",
      title: "Run make",
      toolUseId: "toolu_1",
      surface: "run",
      expired: false,
      yours: null,
    };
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

  it("is taken from the followed session while it works, and handed back", () => {
    expect(pauseTarget()?.id).toBe("t1");
    swapLead();
    expect(mocks.setPaused).toHaveBeenCalledWith("t1", true, null);
    applyPauseState({ taskId: "t1", paused: true, held: null });
    swapLead();
    expect(mocks.setPaused).toHaveBeenLastCalledWith("t1", false, null);
    // An idle session that isn't paused has nothing to pause.
    vi.clearAllMocks();
    usePause.setState({ states: new Map() });
    useAgents.setState({ tasks: new Map([["t1", task({ status: "ready" })]]) });
    swapLead();
    expect(mocks.setPaused).not.toHaveBeenCalled();
  });

  it("steps only a paused session", async () => {
    const step = leadActions.find((a) => a.id === "agents.stepAgent")!;
    expect(step.enabled?.({} as never)).toBe(false);
    applyPauseState({ taskId: "t1", paused: true, held: null });
    expect(step.enabled?.({} as never)).toBe(true);
    await step.run({} as never);
    expect(mocks.step).toHaveBeenCalledWith("t1");
  });

  it("goes back with the files the user changed", () => {
    swapLead();
    applyPauseState({ taskId: "t1", paused: true, held: null });
    noteLedFile("t1", "/p/src/a.ts");
    noteLedFile("t1", "/p/src/a.ts");
    swapLead();
    expect(mocks.setPaused).toHaveBeenLastCalledWith("t1", false, expect.stringContaining("changed src/a.ts."));
    expect(handBackNote([], "/p")).toBeUndefined();
  });
});

describe("a file the user works in", () => {
  it("is told to the host until it is given back or the turn ends", () => {
    const off = shareYours();
    try {
      claimFile("t1", "/p/a.ts");
      expect(mocks.yours).toHaveBeenLastCalledWith("t1", ["/p/a.ts"]);
      claimFile("t1", "/p/b.ts");
      expect(mocks.yours).toHaveBeenLastCalledWith("t1", ["/p/a.ts", "/p/b.ts"]);
      useYours.getState().items[0]!.giveBack();
      expect(mocks.yours).toHaveBeenLastCalledWith("t1", ["/p/b.ts"]);
      giveBackAll("t1");
      expect(mocks.yours).toHaveBeenLastCalledWith("t1", []);
    } finally {
      off();
    }
  });
});
