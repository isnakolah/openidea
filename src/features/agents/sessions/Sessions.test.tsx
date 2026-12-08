import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentEntry, AgentProvider, AgentStatus, AgentTask, AgentWorkStatus } from "@/bindings";
import { forkExternalSessions, importExternalSessions, useAgents } from "../store";
import { SessionWidget } from "./SessionWidget";
import { SessionsOverlay } from "./SessionsPopup";
import { newSession, openSessions, useSessionsUi } from "./sessionsState";

const mocks = vi.hoisted(() => ({ openHome: vi.fn(), switchToWorkItem: vi.fn(), executeAction: vi.fn() }));
vi.mock("../store", async (original) => ({
  ...(await original<typeof import("../store")>()),
  openHome: mocks.openHome,
  refreshProviders: vi.fn(async () => {}),
  refreshModels: vi.fn(async () => {}),
  ensureExternalSessions: vi.fn(async () => {}),
  refreshExternalSessions: vi.fn(async () => {}),
  importExternalSessions: vi.fn(async () => {}),
  forkExternalSessions: vi.fn(async () => {}),
}));
vi.mock("../workItemSwitch", () => ({ switchToWorkItem: mocks.switchToWorkItem }));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction: mocks.executeAction,
}));

const provider = {
  id: "claude",
  name: "Claude Code",
  command: "claude",
  installed: true,
  commands: [],
  config: [],
  thoughtLevels: {},
  env: {},
  source: { kind: "builtin" },
} as unknown as AgentProvider;

const task = (id: string, status: AgentStatus, extra: Partial<AgentTask> = {}): AgentTask =>
  ({
    id,
    title: `Task ${id}`,
    provider: "claude",
    status,
    isolation: "worktree",
    branch: `agent/${id}`,
    cwd: `/dev/app.worktrees/${id}`,
    createdMs: 1,
    updatedMs: 1,
    config: [],
    commands: [],
    queue: [],
    usage: null,
    ...extra,
  }) as unknown as AgentTask;

const work = (t: string, w: Partial<AgentWorkStatus> = {}): AgentWorkStatus => ({
  task: t,
  worktree: true,
  worktreeRemoved: false,
  branchExists: true,
  unmerged: 0,
  commits: 0,
  target: "main",
  uncommitted: 0,
  ...w,
});

function seed(
  tasks: AgentTask[],
  extra: { unread?: string[]; docked?: string; entries?: [string, AgentEntry[]][] } = {},
) {
  useAgents.setState((s) => ({
    providers: [provider],
    draft: { ...s.draft, provider: "claude" },
    tasks: new Map(tasks.map((t) => [t.id, t])),
    unread: new Set(extra.unread ?? []),
    entries: new Map(extra.entries ?? tasks.map((t) => [t.id, []])),
    docked: extra.docked ?? null,
  }));
}

beforeEach(() => {
  useSessionsUi.setState({ open: false, select: null, status: new Map() });
});
afterEach(() => {
  vi.clearAllMocks();
  useAgents.setState({ awaitingCommit: new Set(), awaitingPush: new Set(), external: [], importing: new Set() });
});

describe("session widget", () => {
  it("keeps the current session's name, and counts finished sessions on its corner", () => {
    seed([task("a", "ready"), task("b", "ready"), task("c", "ready")], { docked: "a", unread: ["b", "c"] });
    render(<SessionWidget />);
    const widget = screen.getByRole("button", { name: "Switch Session. 2 sessions finished" });
    expect(widget).toHaveTextContent("Task a");
    expect(widget).toHaveTextContent("2");
    fireEvent.click(widget);
    expect(useSessionsUi.getState()).toMatchObject({ open: true, select: "b" });
  });

  it("puts a session that needs the user before finished ones, counting both", () => {
    seed([task("a", "running"), task("b", "ready"), task("c", "needsInput")], { docked: "a", unread: ["b"] });
    render(<SessionWidget />);
    const widget = screen.getByRole("button", { name: "Switch Session. 1 session needs you · 1 session finished" });
    expect(widget).toHaveTextContent("2");
    fireEvent.click(widget);
    expect(useSessionsUi.getState().select).toBe("c");
  });

  it("dots in Sessions the rows its count is made of, and selects the newest", () => {
    seed(
      [
        task("a", "ready"),
        task("b", "ready", { updatedMs: 5 }),
        task("c", "ready", { updatedMs: 9 }),
        task("d", "ready"),
      ],
      { docked: "a", unread: ["a", "b", "c"] },
    );
    render(
      <>
        <SessionWidget />
        <SessionsOverlay />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch Session. 2 sessions finished" }));
    expect(useSessionsUi.getState().select).toBe("c");
    const list = screen.getByRole("listbox", { name: "Sessions" });
    const dotted = within(list)
      .getAllByRole("img", { name: "Unread" })
      .map((dot) => dot.closest('[role="option"]')?.textContent);
    expect(dotted).toEqual([expect.stringContaining("Task c"), expect.stringContaining("Task b")]);
    expect(within(list).getByRole("option", { selected: true })).toHaveTextContent("Task c");
  });

  it("counts a session waiting on a commit it prepared, and says so when it is the current one", () => {
    seed([task("a", "running"), task("b", "running")], { docked: "a" });
    useAgents.setState({ awaitingCommit: new Set(["a", "b"]) });
    render(<SessionWidget />);
    const widget = screen.getByRole("button", {
      name: "Switch Session. Waiting for you · press Commit in the Commit window · 1 session needs you",
    });
    expect(widget).toHaveTextContent("1");
    fireEvent.click(widget);
    expect(useSessionsUi.getState().select).toBe("b");
  });

  it("opens Sessions from +, and the full page when New Session is pressed again", () => {
    seed([]);
    render(<SessionWidget />);
    fireEvent.click(screen.getByRole("button", { name: /^New Session/ }));
    expect(useSessionsUi.getState().open).toBe(true);
    act(() => newSession());
    expect(useSessionsUi.getState().open).toBe(false);
    expect(mocks.openHome).toHaveBeenCalledOnce();
  });
});

describe("Sessions", () => {
  it("groups sessions and shows the selected one's unmerged work", () => {
    seed([task("wait", "needsInput"), task("done", "ready")]);
    useSessionsUi.setState({ status: new Map([["done", work("done", { unmerged: 3, commits: 3 })]]) });
    act(() => openSessions("done"));
    render(<SessionsOverlay />);
    const list = screen.getByRole("listbox", { name: "Sessions" });
    expect(within(list).getByRole("group", { name: "Needs you" })).toHaveTextContent("Task wait");
    const ready = within(list).getByRole("group", { name: "Ready" });
    expect(within(ready).getByRole("option", { name: /Task done/ })).toHaveAttribute("aria-selected", "true");
    expect(ready).toHaveTextContent("Not merged");
    expect(screen.getByText("3 commits not yet merged into main")).toBeInTheDocument();
  });

  it("lists a session waiting on a commit with the ones that need you, with the way to the Commit window", () => {
    seed([task("commit", "running"), task("done", "ready")]);
    useAgents.setState({ awaitingCommit: new Set(["commit"]) });
    act(() => openSessions("commit"));
    render(<SessionsOverlay />);
    const list = screen.getByRole("listbox", { name: "Sessions" });
    const needs = within(list).getByRole("group", { name: "Needs you" });
    expect(needs).toHaveTextContent("Task commit");
    expect(needs).toHaveTextContent("Needs you: Commit");
    expect(screen.getAllByText("Waiting for you · press Commit in the Commit window").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Open Commit" }));
    expect(useSessionsUi.getState().open).toBe(false);
    expect(mocks.executeAction).toHaveBeenCalledWith("vcs.commit");
  });

  it("selects on click and opens only the chat from Open Chat Only", () => {
    seed([task("one", "ready"), task("two", "ready", { updatedMs: 2 })]);
    act(() => openSessions());
    render(<SessionsOverlay />);
    const one = screen.getByRole("option", { name: /Task one/ });
    fireEvent.click(one);
    expect(one).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Open Chat Only" }));
    expect(useSessionsUi.getState().open).toBe(false);
    expect(mocks.switchToWorkItem).toHaveBeenCalledWith(
      expect.anything(),
      "chat",
      expect.objectContaining({ id: "one" }),
    );
  });

  it("lists sessions not imported yet last, and imports one from its details", () => {
    seed([task("done", "ready")]);
    useAgents.setState({
      external: [
        { provider: "claude", sessionId: "s1", title: "From terminal", cwd: null, updatedMs: 1, inUse: false },
        { provider: "claude", sessionId: "s2", title: "Open elsewhere", cwd: "/elsewhere", updatedMs: 0, inUse: true },
      ],
    });
    act(() => openSessions());
    render(<SessionsOverlay />);
    const list = screen.getByRole("listbox", { name: "Sessions" });
    const groups = within(list)
      .getAllByRole("group")
      .map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Ready", "Not imported"]);
    fireEvent.click(within(list).getByRole("option", { name: /From terminal/ }));
    fireEvent.click(screen.getByRole("button", { name: "Import and Open" }));
    expect(importExternalSessions).toHaveBeenCalledWith([
      { provider: "claude", sessionId: "s1", title: "From terminal" },
    ]);
    expect(useSessionsUi.getState().open).toBe(false);
  });

  it("forks a session another app has open on double click", () => {
    seed([]);
    useAgents.setState({
      external: [
        { provider: "claude", sessionId: "s2", title: "Open elsewhere", cwd: "/elsewhere", updatedMs: 0, inUse: true },
      ],
    });
    act(() => openSessions());
    render(<SessionsOverlay />);
    expect(screen.getByText("Another app has this session open. Fork copies it so both can continue.")).toBeTruthy();
    fireEvent.doubleClick(screen.getByRole("option", { name: /Open elsewhere/ }));
    expect(forkExternalSessions).toHaveBeenCalledWith([
      { provider: "claude", sessionId: "s2", cwd: "/elsewhere", title: "Open elsewhere" },
    ]);
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("opens the selected row's chat with Alt+Enter from the list", () => {
    seed([task("one", "ready")]);
    act(() => openSessions());
    render(<SessionsOverlay />);
    fireEvent.keyDown(screen.getByRole("option", { name: /Task one/ }), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("option", { name: /Task one/ }), { key: "Enter", altKey: true });
    expect(mocks.switchToWorkItem).toHaveBeenCalledWith(
      expect.anything(),
      "chat",
      expect.objectContaining({ id: "one" }),
    );
  });
});
