import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useEditorRegistry, type TextEditorHandle } from "@/editor/api";

const mocks = vi.hoisted(() => ({
  setPaused: vi.fn(async () => ({ status: "ok", data: null })),
  step: vi.fn(async () => ({ status: "ok", data: null })),
}));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return { ...actual, commands: { ...actual.commands, agentSetPaused: mocks.setPaused, agentStep: mocks.step } };
});
import { applyPauseState, usePause } from "../pause";
import { useAgents } from "../store";
import { FollowBar } from "./FollowBar";
import { resetFollow, useFollow } from "./followStore";

const PATH = "/w/Foo.cs";
const ENTRIES: AgentEntry[] = [
  { type: "user", text: "go", attachments: [] },
  {
    type: "tool",
    id: "e1",
    title: "Edit Foo.cs",
    kind: "edit",
    status: "completed",
    locations: [],
    output: null,
    diffs: [],
    focus: { path: PATH, line: 3 },
    surface: "editor",
  } as AgentEntry,
];

function setUp(toolProfile: AgentTask["toolProfile"] = "workbench") {
  const task = {
    id: "t1",
    status: "running",
    provider: "claude",
    title: "Task",
    updatedMs: 1,
    toolProfile,
  } as AgentTask;
  useAgents.setState({
    tasks: new Map([["t1", task]]),
    entries: new Map([["t1", ENTRIES]]),
    providers: [{ id: "claude", name: "Claude Code" }] as never,
  });
  useEditorRegistry.setState({
    active: { ctx: { path: PATH }, view: { focus: vi.fn() } } as unknown as TextEditorHandle,
  });
  useFollow.setState({ task: "t1", active: true, worked: true });
}

const renderBar = () => render(<FollowBar path={PATH} banner={{ text: "following" }} />);

describe("FollowBar of a paused session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePause.setState({ states: new Map() });
    setUp();
  });
  afterEach(() => {
    cleanup();
    resetFollow();
    useEditorRegistry.setState({ active: null });
  });

  it("pauses from the bar while following a session that works through the IDE", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Pause Agent" }));
    expect(mocks.setPaused).toHaveBeenCalledWith("t1", true);
  });

  it("has no Pause for a session with its own tools", () => {
    setUp("native");
    renderBar();
    expect(screen.queryByRole("button", { name: "Pause Agent" })).toBeNull();
  });

  it("shows the call it holds, with Step and Resume", () => {
    applyPauseState({
      taskId: "t1",
      paused: true,
      held: {
        tool: "run_command",
        title: "Run dotnet ef database update",
        toolUseId: "toolu_1",
        surface: "run",
        expired: false,
      },
    });
    renderBar();
    expect(screen.getByText("Paused before")).toBeTruthy();
    expect(screen.getByText("Run dotnet ef database update")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    expect(mocks.step).toHaveBeenCalledWith("t1");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(mocks.setPaused).toHaveBeenCalledWith("t1", false);
  });

  it("says the next edit or command waits while nothing is held yet", () => {
    applyPauseState({ taskId: "t1", paused: true, held: null });
    renderBar();
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("The next edit or command waits")).toBeTruthy();
  });
});
