import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useEditorRegistry, type TextEditorHandle } from "@/editor/api";
import { useAgents } from "../store";
import { FollowBar } from "./FollowBar";
import { resetFollow, useFollow } from "./followStore";
import type { ToolEntry } from "./model";

const PATH = "/w/Foo.cs";

function tool(id: string, patch: Partial<ToolEntry> = {}): ToolEntry {
  return {
    type: "tool",
    id,
    title: id,
    kind: "edit",
    status: "completed",
    locations: [],
    output: null,
    diffs: [],
    ...patch,
  };
}

const ENTRIES: AgentEntry[] = [
  { type: "user", text: "go", attachments: [] },
  tool("e1", { focus: { path: PATH, line: 10 } }),
  tool("e2", { focus: { path: PATH, line: 357 } }),
];

const focus = vi.fn();

function setUp(entries: AgentEntry[] = ENTRIES) {
  const task = { id: "t1", status: "running", provider: "claude-code", title: "Task", updatedMs: 1 } as AgentTask;
  useAgents.setState({
    tasks: new Map([["t1", task]]),
    entries: new Map([["t1", entries]]),
    providers: [{ id: "claude-code", name: "Claude Code" }] as never,
  });
  useEditorRegistry.setState({ active: { ctx: { path: PATH }, view: { focus } } as unknown as TextEditorHandle });
  useFollow.setState({ task: "t1", active: true, worked: true });
}

const renderBar = () => render(<FollowBar path={PATH} banner={{ text: "following" }} />);

describe("FollowBar", () => {
  beforeEach(() => setUp());
  afterEach(() => {
    resetFollow();
    useEditorRegistry.setState({ active: null });
  });

  it("names the agent, where it changed last and which change of the turn this is", () => {
    renderBar();
    expect(screen.getByText("Following Claude Code")).toBeTruthy();
    expect(screen.getByText("Foo.cs:358")).toBeTruthy();
    expect(screen.getByText("Change 2 of 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("takes over with the primary button, then offers Follow Again in a bar of its own", () => {
    const { container } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Take Over" }));
    expect(useFollow.getState().follow).toMatchObject({ mode: "paused", by: "user" });
    expect(focus).toHaveBeenCalled();
    expect(screen.getByText("You have control")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Claude Code last changed Foo.cs:358" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Follow Again" }));
    expect(useFollow.getState().follow).toEqual({ mode: "following" });
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it("shows the change the user stepped to, and disables stepping past the ends", () => {
    useFollow.setState({ changeAt: "e1" });
    renderBar();
    expect(screen.getByText("Change 1 of 2")).toBeTruthy();
    const [prev, next] = screen.getAllByRole("button").filter((b) => b.closest('[role="group"]'));
    expect((prev as HTMLButtonElement).disabled).toBe(true);
    expect((next as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows while the agent runs a command, before it changed any file", () => {
    setUp([
      { type: "user", text: "go", attachments: [] },
      tool("r1", {
        kind: "execute",
        status: "running",
        title: "Run cargo test",
        surface: "run",
      }),
    ]);
    renderBar();
    expect(screen.getByText("Following Claude Code")).toBeTruthy();
    expect(screen.getByText("Run cargo test")).toBeTruthy();
  });

  it("shows nothing while the agent only reads", () => {
    setUp([{ type: "user", text: "go", attachments: [] }, tool("r1", { kind: "read", status: "running" })]);
    const { container } = renderBar();
    expect(container.textContent).toBe("");
  });

  it("takes the line from the agent's caret when the tool doesn't name one", () => {
    setUp([{ type: "user", text: "go", attachments: [] }, tool("e1", { locations: [PATH] })]);
    useFollow.setState({ caretLine: { path: PATH, task: "t1", line: 41 } });
    renderBar();
    expect(screen.getByText("Foo.cs:42")).toBeTruthy();
  });
});
