import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentEntry, AgentProvider, AgentStatus, AgentTask, AgentWorkStatus } from "@/bindings";
import { useKeymap } from "@/platform/keymap";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { useContextMenuStore, type MenuItem } from "@/ui";
import { HOME, forkExternalSessions, importExternalSessions, updateComposer, useAgents } from "../store";
import { SessionWidget } from "./SessionWidget";
import { SessionsOverlay } from "./SessionsPopup";
import { newSession, openSessions, useSessionsUi } from "./sessionsState";
import { prThreadsKey, usePrThreads } from "./prThreads";
import { usePrReplyDrafts } from "@/workbench/contributions";

const mocks = vi.hoisted(() => ({
  openHome: vi.fn(),
  switchToWorkItem: vi.fn(),
  executeAction: vi.fn(),
}));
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
vi.mock("../workItemSwitch", () => ({
  switchToWorkItem: mocks.switchToWorkItem,
}));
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
  extra: {
    unread?: string[];
    docked?: string;
    entries?: [string, AgentEntry[]][];
  } = {},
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
  useAgents.setState({
    awaitingCommit: new Set(),
    awaitingPush: new Set(),
    external: [],
    importing: new Set(),
  });
});

/** Picks `option` in the toolbar dropdown `label`. */
function choose(label: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  const popup = screen.getAllByRole("listbox").find((l) => l.getAttribute("aria-label") !== "Sessions")!;
  fireEvent.click(within(popup).getByRole("option", { name: option }));
}

describe("session widget", () => {
  it("keeps the current session's name, and counts finished sessions on its corner", () => {
    seed([task("a", "ready"), task("b", "ready"), task("c", "ready")], {
      docked: "a",
      unread: ["b", "c"],
    });
    render(<SessionWidget />);
    const widget = screen.getByRole("button", {
      name: "Switch Session. 2 sessions finished",
    });
    expect(widget).toHaveTextContent("Task a");
    expect(widget.closest("[role='group']")).toHaveTextContent(/2$/);
    fireEvent.click(widget);
    expect(useSessionsUi.getState()).toMatchObject({ open: true, select: "b" });
  });

  it("puts a session that needs the user before finished ones, counting both", () => {
    seed([task("a", "running"), task("b", "ready"), task("c", "needsInput")], {
      docked: "a",
      unread: ["b"],
    });
    render(<SessionWidget />);
    const widget = screen.getByRole("button", {
      name: "Switch Session. 1 session needs you · 1 session finished",
    });
    expect(widget.closest("[role='group']")).toHaveTextContent(/2$/);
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
    fireEvent.click(
      screen.getByRole("button", {
        name: "Switch Session. 2 sessions finished",
      }),
    );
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
    expect(widget.closest("[role='group']")).toHaveTextContent(/1$/);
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
    useSessionsUi.setState({
      status: new Map([["done", work("done", { unmerged: 3, commits: 3 })]]),
    });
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
        {
          provider: "claude",
          sessionId: "s1",
          title: "From terminal",
          cwd: null,
          updatedMs: 1,
          inUse: false,
          createdMs: null,
          forkable: true,
        },
        {
          provider: "claude",
          sessionId: "s2",
          title: "Open elsewhere",
          cwd: "/elsewhere",
          updatedMs: 0,
          inUse: true,
          createdMs: null,
          forkable: true,
        },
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
        {
          provider: "claude",
          sessionId: "s2",
          title: "Open elsewhere",
          cwd: "/elsewhere",
          updatedMs: 0,
          inUse: true,
          createdMs: null,
          forkable: true,
        },
      ],
    });
    act(() => openSessions());
    render(<SessionsOverlay />);
    expect(screen.getByText("Another app has this session open. Fork copies it so both can continue.")).toBeTruthy();
    fireEvent.doubleClick(screen.getByRole("option", { name: /Open elsewhere/ }));
    expect(forkExternalSessions).toHaveBeenCalledWith([
      {
        provider: "claude",
        sessionId: "s2",
        cwd: "/elsewhere",
        title: "Open elsewhere",
      },
    ]);
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("opens the selected row's chat with Alt+Enter from the list", () => {
    seed([task("one", "ready")]);
    act(() => openSessions());
    render(<SessionsOverlay />);
    fireEvent.keyDown(screen.getByRole("option", { name: /Task one/ }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(screen.getByRole("option", { name: /Task one/ }), {
      key: "Enter",
      altKey: true,
    });
    expect(mocks.switchToWorkItem).toHaveBeenCalledWith(
      expect.anything(),
      "chat",
      expect.objectContaining({ id: "one" }),
    );
  });
});

describe("Sessions in a project with a workflow", () => {
  const stages = ["ticket", "plan", "build", "pr", "review"].map((id) => ({
    id,
    label: id === "pr" ? "PR" : id[0]!.toUpperCase() + id.slice(1),
    skill: null,
    checks: [],
  }));
  beforeEach(() => {
    useProjectWorkflow.setState({
      workflow: {
        version: 1,
        jira: {
          baseUrl: "https://jira.example.org",
          project: "CRT",
          transitions: {},
        },
        azureDevops: null,
        worktree: {} as never,
        stages,
        review: null,
        layers: [],
      },
      error: null,
    });
    useSessionsUi.setState({ grouping: "ticket", tag: "all" });
  });
  afterEach(() => {
    useProjectWorkflow.setState({ workflow: null, error: null });
    useContextMenuStore.setState({ menu: null });
  });

  const flowTasks = () => [
    task("round", "ready", {
      branch: "feature/CRT-719-round",
      updatedMs: 5,
      workflow: {
        ticketKey: "CRT-719",
        tag: "task",
        stage: "review",
        round: 1,
        pr: {
          provider: "azureDevOps",
          id: "8768",
          url: "https://dev.example.org/pullrequest/8768",
        },
      },
    }),
    task("spike", "ready", {
      isolation: "local",
      branch: "main",
      updatedMs: 3,
      workflow: { tag: "research" },
    }),
  ];

  it("groups rows by ticket with their tag, stage and pull request, and filters them by tag", () => {
    seed(flowTasks());
    act(() => openSessions("round"));
    render(<SessionsOverlay />);
    const list = screen.getByRole("listbox", { name: "Sessions" });
    const ticket = within(list).getByRole("group", { name: "CRT-719" });
    const row = within(ticket).getByRole("option", { name: /Task round/ });
    expect(row).toHaveTextContent("Task");
    expect(row).toHaveTextContent("5/5 Review");
    expect(row).toHaveTextContent("PR 8768");
    expect(within(list).getByRole("group", { name: "No ticket" })).toHaveTextContent("Task spike");
    expect(screen.getByRole("img", { name: "Stage 5 of 5: Review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "CRT-719" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PR 8768" })).toBeInTheDocument();

    choose("Show sessions tagged", "Research");
    expect(within(list).queryByRole("option", { name: /Task round/ })).toBeNull();
    expect(within(list).getByRole("option", { name: /Task spike/ })).toBeInTheDocument();

    choose("Group sessions by", "Status");
    expect(within(list).getByRole("group", { name: "Ready" })).toHaveTextContent("Task spike");
  });

  it("says what holds a session's stage and who voted on its pull request", () => {
    const pr = {
      provider: "azureDevOps" as const,
      id: "8768",
      url: "https://dev.example.org/pullrequest/8768",
    };
    const key = prThreadsKey(pr);
    usePrThreads.setState({
      byPr: new Map([
        [
          key,
          {
            open: 1,
            first: { id: 7, url: "https://t", path: "src/Scope.cs", line: 492 },
          },
        ],
      ]),
      votes: new Map([
        [
          key,
          [
            { name: "Tim", vote: 10 },
            { name: "Pawel", vote: 0 },
          ],
        ],
      ]),
    });
    const review = task("rev", "ready", {
      updatedMs: 9,
      workflow: { ticketKey: "CRT-703", tag: "review", stage: "comments" },
    });
    const running = task("build", "running", {
      updatedMs: 8,
      workflow: { ticketKey: "CRT-670", stage: "build" },
    });
    useProjectWorkflow.setState((s) => ({
      ...s,
      workflow: {
        ...s.workflow!,
        review: {
          stages: ["intro", "worktree", "prereview", "comments", "send"],
          group: null,
        },
      },
    }));
    usePrReplyDrafts.setState({ drafted: new Set(["8768:7"]) });
    const ticketCard = {
      type: "card",
      card: {
        id: "t",
        kind: "ticket",
        state: "done",
        data: { key: "CRT-719", type: "Story", status: "Review" },
      },
    } as AgentEntry;
    seed([...flowTasks(), review, running], {
      entries: [
        [
          "rev",
          [
            {
              type: "card",
              card: { id: "r", kind: "reviewSend", state: "active", data: {} },
            } as AgentEntry,
          ],
        ],
        ["round", [ticketCard]],
      ],
    });
    act(() => openSessions("round"));
    render(<SessionsOverlay />);
    const list = screen.getByRole("listbox", { name: "Sessions" });
    expect(within(list).getByRole("option", { name: /Task rev/ })).toHaveTextContent("4/5 Comments · review not sent");
    expect(within(list).getByRole("option", { name: /Task build/ })).toHaveTextContent("3/5 Build · agent working");
    const round = within(list).getByRole("option", { name: /Task round/ });
    expect(round).toHaveTextContent("1 thread open");
    // An open thread waits on the user: the current stage is marked so.
    expect(round.querySelector("[class*=needsYou]")).not.toBeNull();
    expect(screen.getByText(/Tim approved/)).toBeInTheDocument();
    expect(screen.getByText(/Pawel: no vote/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scope.cs:492" })).toBeInTheDocument();
    expect(screen.getByText(/reply drafted/)).toBeInTheDocument();
    expect(screen.getByText(/Story · Jira: Review/)).toBeInTheDocument();
    usePrThreads.setState({ byPr: new Map(), votes: new Map() });
    usePrReplyDrafts.setState({ drafted: new Set() });
  });

  it("tags, groups and removes the worktree of a session from its right-click menu", () => {
    seed(flowTasks());
    act(() => openSessions());
    render(<SessionsOverlay />);
    fireEvent.contextMenu(screen.getByRole("option", { name: /Task spike/ }));
    const items = useContextMenuStore.getState().menu!.items as Extract<MenuItem, { label: string }>[];
    const labels = items.filter((i) => "label" in i).map((i) => i.label);
    expect(labels).toEqual([
      "Switch to Session",
      "Open Chat Only",
      "Rename…",
      "Copy Session ID",
      "Mark as Unread",
      "Tag",
      "Group under Ticket…",
      "Archive",
      "Delete…",
    ]);
    const tag = items.find((i) => i.label === "Tag")!;
    const tagItems = (tag as { submenu: Extract<MenuItem, { label: string }>[] }).submenu.filter((i) => "label" in i);
    expect(tagItems.map((i) => [i.label, !!(i as { checked?: boolean }).checked])).toEqual([
      ["Task", false],
      ["Review", false],
      ["Research", true],
      ["No tag", false],
    ]);
    (tagItems[1] as { run: () => void }).run();
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.setSessionTag", {
      task: "spike",
      tag: "review",
    });

    const ticket = items.find((i) => i.label === "Group under Ticket…")!;
    const ticketItems = (ticket as { submenu: Extract<MenuItem, { label: string }>[] }).submenu.filter(
      (i) => "label" in i,
    );
    expect(ticketItems.map((i) => i.label)).toEqual(["CRT-719", "Other Ticket…"]);
    (ticketItems[0] as { run: () => void }).run();
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.groupUnderTicket", { task: "spike", key: "CRT-719" });
    // A session in the main checkout has no worktree to remove.
    expect(items.find((i) => i.label === "Remove Worktree…")).toBeUndefined();
  });

  it("groups under a typed ticket from Other Ticket…, keeping Sessions open", () => {
    seed(flowTasks());
    act(() => openSessions());
    render(<SessionsOverlay />);
    fireEvent.contextMenu(screen.getByRole("option", { name: /Task spike/ }));
    const ticket = useContextMenuStore
      .getState()
      .menu!.items.find((i) => "label" in i && i.label === "Group under Ticket…");
    const other = (ticket as { submenu: MenuItem[] }).submenu.find((i) => "label" in i && i.label === "Other Ticket…");
    act(() => (other as { run: () => void }).run());
    const search = screen.getByRole("textbox", {
      name: "Ticket key or search",
    });
    fireEvent.change(search, { target: { value: "crt-9" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.groupUnderTicket", { task: "spike", key: "CRT-9" });
    expect(screen.queryByRole("textbox", { name: "Ticket key or search" })).toBeNull();
    expect(useSessionsUi.getState().open).toBe(true);
  });

  it("keeps the plain list and menu in a project without a workflow", () => {
    useProjectWorkflow.setState({ workflow: null, error: null });
    seed(flowTasks());
    act(() => openSessions());
    render(<SessionsOverlay />);
    expect(screen.queryByRole("button", { name: "Group sessions by" })).toBeNull();
    expect(screen.getByRole("option", { name: /Task round/ })).not.toHaveTextContent("5/5");
    fireEvent.contextMenu(screen.getByRole("option", { name: /Task spike/ }));
    const labels = useContextMenuStore
      .getState()
      .menu!.items.flatMap((i) => ("label" in i && i.label ? [i.label] : []));
    expect(labels).not.toContain("Tag");
  });
});

describe("Sessions row menu and keys", () => {
  const menuNames = () =>
    useContextMenuStore
      .getState()
      .menu!.items.map((i) =>
        i.kind === "separator" ? "-" : "action" in i ? i.action : (i as { id?: string; label: string }).id,
      );
  beforeEach(() => {
    useProjectWorkflow.setState({ workflow: null, error: null });
    useKeymap.setState({
      overrides: {
        "agents.renameTask": ["F2"],
        "agents.archiveTasks": ["Meta+Shift+E"],
        "agents.deleteTasks": ["Meta+Backspace"],
      },
    });
  });
  afterEach(() => {
    useKeymap.setState({ overrides: {} });
    useContextMenuStore.setState({ menu: null });
  });
  const three = () => [
    task("one", "ready", {
      updatedMs: 3,
      capabilities: { fork: true },
    } as Partial<AgentTask>),
    task("two", "ready", { updatedMs: 2 }),
    task("three", "ready", { updatedMs: 1 }),
  ];
  const prompt = () => screen.getByRole("dialog").querySelector<HTMLElement>("[contenteditable]")!;

  it("offers the Agents panel's session actions in a project without a workflow", () => {
    seed(three());
    act(() => openSessions());
    render(<SessionsOverlay />);
    fireEvent.contextMenu(screen.getByRole("option", { name: /Task one/ }));
    expect(menuNames()).toEqual([
      "switch",
      "chat",
      "-",
      "agents.renameTask",
      "agents.copySessionId",
      "agents.markTasksUnread",
      "-",
      "agents.forkTask",
      "-",
      "agents.mergeBack",
      "agents.removeWorktree",
      "-",
      "agents.archiveTasks",
      "archive-below",
      "agents.deleteTasks",
    ]);
    expect(menuNames()).not.toContain("tag");
    expect(menuNames()).not.toContain("ticket");
  });

  it("opens the selected row's menu with Shift+F10", () => {
    seed(three());
    act(() => openSessions("two"));
    render(<SessionsOverlay />);
    fireEvent.keyDown(screen.getByRole("option", { name: /Task two/ }), {
      key: "F10",
      code: "F10",
      shiftKey: true,
    });
    expect(menuNames()).toContain("agents.deleteTasks");
    expect(useContextMenuStore.getState().menu!.items).toContainEqual(
      expect.objectContaining({ action: "agents.deleteTasks", arg: ["two"] }),
    );
  });

  it("runs Rename, Archive and Delete on the selected row with the panel's keys", () => {
    seed(three());
    act(() => openSessions("two"));
    render(<SessionsOverlay />);
    const row = screen.getByRole("option", { name: /Task two/ });
    fireEvent.keyDown(row, { key: "F2", code: "F2" });
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.renameTask", "two");
    fireEvent.keyDown(prompt(), {
      key: "E",
      code: "KeyE",
      metaKey: true,
      shiftKey: true,
    });
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.archiveTasks", ["two"]);
    fireEvent.keyDown(row, {
      key: "Backspace",
      code: "Backspace",
      metaKey: true,
    });
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.deleteTasks", ["two"]);
    // A held key doesn't run again on each row the selection moves to.
    mocks.executeAction.mockClear();
    fireEvent.keyDown(row, {
      key: "Backspace",
      code: "Backspace",
      metaKey: true,
      repeat: true,
    });
    expect(mocks.executeAction).not.toHaveBeenCalled();
  });

  it("leaves ⌘⌫ to the prompt while it has text", () => {
    seed(three());
    act(() => openSessions("two"));
    render(<SessionsOverlay />);
    act(() => updateComposer(HOME, { text: "Task" }));
    fireEvent.keyDown(prompt(), {
      key: "Backspace",
      code: "Backspace",
      metaKey: true,
    });
    expect(mocks.executeAction).not.toHaveBeenCalledWith("agents.deleteTasks", expect.anything());
    act(() => updateComposer(HOME, { text: "" }));
  });

  it("selects the next row and keeps the focus in Sessions after a delete or archive", () => {
    seed(three());
    act(() => openSessions("two"));
    render(<SessionsOverlay />);
    fireEvent.keyDown(screen.getByRole("option", { name: /Task two/ }), {
      key: "Backspace",
      code: "Backspace",
      metaKey: true,
    });
    expect(mocks.executeAction).toHaveBeenCalledWith("agents.deleteTasks", ["two"]);
    (document.activeElement as HTMLElement | null)?.blur();
    act(() =>
      useAgents.setState((s) => {
        const tasks = new Map(s.tasks);
        tasks.delete("two");
        return { tasks };
      }),
    );
    expect(screen.getByRole("option", { name: /Task three/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    // Archiving the last row selects the one above it.
    act(() =>
      useAgents.setState((s) => ({
        tasks: new Map(s.tasks).set("three", {
          ...s.tasks.get("three")!,
          status: "archived",
        }),
      })),
    );
    expect(screen.getByRole("option", { name: /Task one/ })).toHaveAttribute("aria-selected", "true");
  });
});
