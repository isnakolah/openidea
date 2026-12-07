import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AgentChange, AgentEntry, AgentProvider, AgentStatus, AgentTask } from "@/bindings";
import { NewTaskTitleItem } from "./NewTaskTitleItem";
import { useAgents } from "./store";
import { newTask, useWidgetPopups } from "./widgetPopups";

const mocks = vi.hoisted(() => ({
  openHome: vi.fn(),
  openRequest: vi.fn(),
  openReview: vi.fn(),
  openChat: vi.fn(),
}));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openHome: mocks.openHome,
}));
vi.mock("./widgetActions", () => ({
  openRequest: mocks.openRequest,
  openReview: mocks.openReview,
  openChat: mocks.openChat,
}));
// The launcher holds the full composer; its own behaviour is the New Task page's.
vi.mock("./Launcher", () => ({
  Launcher: () => <div role="dialog" aria-label="Launcher" />,
}));

const provider = (id: string, name: string, installed = true) => ({ id, name, installed }) as AgentProvider;

const task = (id: string, status: AgentStatus, updatedMs = 1): AgentTask =>
  ({
    id,
    title: `Task ${id}`,
    provider: "claude",
    status,
    branch: `agent/${id}-work`,
    createdMs: updatedMs,
    updatedMs,
    config: [],
    commands: [],
    queue: [],
    usage: null,
  }) as unknown as AgentTask;

const setTasks = (tasks: AgentTask[], extra: { unread?: string[]; entries?: [string, AgentEntry[]][] } = {}) =>
  useAgents.setState({
    tasks: new Map(tasks.map((t) => [t.id, t])),
    unread: new Set(extra.unread ?? []),
    entries: new Map(extra.entries ?? []),
  });

describe("NewTaskTitleItem", () => {
  let rects: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    // jsdom lays nothing out: the widget counts as on screen when it has a box.
    rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    useAgents.setState((s) => ({
      providers: [provider("claude", "Claude Code"), provider("codex", "Codex")],
      draft: { ...s.draft, provider: "claude" },
    }));
    setTasks([]);
    useWidgetPopups.setState({ launcher: false, card: false });
  });
  afterEach(() => {
    rects.mockRestore();
    vi.clearAllMocks();
  });

  it("opens the launcher when quiet, and the full page when New Task is pressed again", async () => {
    render(<NewTaskTitleItem />);
    const main = screen.getByRole("button", { name: "New Agent Task with Claude Code" });
    expect(main).toHaveTextContent("New Task");
    expect(screen.queryByRole("button", { name: "New Task" })).toBeNull();
    fireEvent.click(main);
    expect(await screen.findByRole("dialog", { name: "Launcher" })).toBeInTheDocument();
    act(() => newTask());
    expect(mocks.openHome).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Launcher" })).toBeNull();
  });

  it("opens the page when the widget is not on screen", () => {
    rects.mockReturnValue([] as unknown as DOMRectList);
    render(<NewTaskTitleItem />);
    act(() => newTask());
    expect(mocks.openHome).toHaveBeenCalledOnce();
  });

  it("leads with the request that waits on the user, and goes to its answer", () => {
    const ask: AgentEntry = {
      type: "permission",
      id: 3,
      title: "Bash",
      command: "cargo test",
      options: [{ id: "allow", name: "Allow", kind: "allow_once" }],
      chosen: null,
    };
    setTasks([task("8447", "needsInput"), task("8500", "needsInput", 2), task("8423", "ready")], {
      unread: ["8423"],
      entries: [["8447", [ask]]],
    });
    render(<NewTaskTitleItem />);
    const main = screen.getByRole("button", { name: /^Allow command for #8447, 1 more waiting on you/ });
    expect(main).toHaveTextContent("Allow command#8447+1");
    fireEvent.click(main);
    expect(mocks.openRequest).toHaveBeenCalledWith("8447");
    expect(screen.getByRole("button", { name: "New Task" })).toBeInTheDocument();
  });

  it("offers ready work for review", () => {
    setTasks([task("8423", "ready")], { unread: ["8423"] });
    useAgents.setState({
      changes: new Map([["8423", [{ path: "/p/a.ts", added: 2, removed: 1 } as AgentChange]]]),
    });
    render(<NewTaskTitleItem />);
    fireEvent.click(screen.getByRole("button", { name: /^Review #8423/ }));
    expect(mocks.openReview).toHaveBeenCalledWith("8423");
  });

  it("offers no review when the finished task changed nothing", () => {
    setTasks([task("8423", "ready")], { unread: ["8423"] });
    useAgents.setState({ changes: new Map([["8423", []]]) });
    render(<NewTaskTitleItem />);
    fireEvent.click(screen.getByRole("button", { name: "#8423 finished" }));
    expect(mocks.openReview).not.toHaveBeenCalled();
    expect(mocks.openChat).toHaveBeenCalledWith("8423");
  });

  it("shows the activity card while agents work, and Escape closes it", () => {
    const step = { type: "tool", id: "t", title: "cargo nextest", kind: "execute", status: "running" };
    setTasks([task("8447", "running")], { entries: [["8447", [step as AgentEntry]]] });
    render(<NewTaskTitleItem />);
    const main = screen.getByRole("button", { name: "cargo nextest, 1 running" });
    fireEvent.click(main);
    const card = screen.getByRole("dialog", { name: "Agent Activity" });
    expect(card).toHaveTextContent("1 running");
    expect(card).toHaveTextContent("Task 8447");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Agent Activity" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Agent Activity" }));
    fireEvent.click(screen.getByText("Task 8447"));
    expect(mocks.openChat).toHaveBeenCalledWith("8447");
  });
});
