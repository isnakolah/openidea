import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { AgentEntry, AgentTask } from "@/bindings";
import * as actions from "@/platform/actions";
import { registerActions } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { EDITOR_TAB_MIME, type EditorInput } from "@/workbench/contributions";
import { confirm, confirmChecked, showError } from "@/workbench/messages";
import { promptInput } from "@/workbench/inputDialogs";
import { ContextMenuHost, dragSession, hideContextMenu } from "@/ui";
import { AgentsHeaderActions, AgentsView } from "./AgentsView";
import { GROUP_DRAG, REGISTRY_PAGE, SESSION_KIND, TASK_DRAG } from "./model";
import { usePlatform } from "@/platform/platformInfo";
import { useProject } from "@/platform/project";
import { archiveTask, unarchiveTask, deleteTask, dockTask, openTask, respond, showTaskList, useAgents } from "./store";
import { setTaskListOptions, useTaskListOptions } from "./taskListOptions";
import { taskActions, taskMenu, useAgentsHeaderMenu } from "./taskActions";
import { EMPTY_AUTOMATION_SNAPSHOT, useAutomations } from "./automationsModel";
import { setAgentsListView, useWorkItemUi } from "./workItemState";
import styles from "./Agents.module.css";

const editor = vi.hoisted(() => ({
  active: undefined as EditorInput | undefined,
  listener: undefined as ((input: EditorInput) => void) | undefined,
  tabInput: undefined as ((paneId: string, tabId: string) => EditorInput | null) | undefined,
}));

vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  maybeEditorService: () => ({
    activeInput: () => editor.active,
    onActiveInputChange: (listener: typeof editor.listener) => {
      editor.listener = listener;
      return () => {
        editor.listener = undefined;
      };
    },
    tabInput: editor.tabInput,
  }),
}));

vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openTask: vi.fn((id: string) => editor.listener?.({ kind: "agent-session", key: id, data: { task: id } })),
  archiveTask: vi.fn(async () => {}),
  unarchiveTask: vi.fn(async () => {}),
  deleteTask: vi.fn(async () => {}),
  dockTask: vi.fn(),
  setSessionLocation: vi.fn(),
  showTaskList: vi.fn(),
  respond: vi.fn(async () => {}),
  loadEntries: vi.fn(async () => {}),
  refreshChanges: vi.fn(async () => {}),
}));

vi.mock("./SessionEditor", () => ({ SessionEditor: () => <div data-testid="docked-session" /> }));

vi.mock("@/workbench/messages", () => ({
  confirm: vi.fn(async () => true),
  confirmChecked: vi.fn(async () => ({ checked: false })),
  showError: vi.fn(async () => {}),
}));

vi.mock("@/workbench/inputDialogs", () => ({ promptInput: vi.fn(async () => null) }));

function task(
  id: string,
  status: AgentTask["status"] = "ready",
  isolation: AgentTask["isolation"] = "local",
): AgentTask {
  return {
    id,
    title: id,
    status,
    isolation,
    provider: "codex",
    model: null,
    cwd: "/project",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    usage: null,
    queue: [],
  };
}

const row = (id: string) =>
  within(screen.getByRole("tree", { name: "Agent tasks" }))
    .getByText(id)
    .closest('[role="treeitem"]')!;
const select = (id: string, modifiers: MouseEventInit = {}) => {
  const el = row(id);
  fireEvent.mouseDown(el, { button: 0, ...modifiers });
  fireEvent.click(el, { button: 0, ...modifiers });
};
const selectedTasks = () =>
  screen
    .queryAllByRole("treeitem", { selected: true })
    .filter((item) => item.getAttribute("aria-level") === "2")
    .map((item) => item.querySelector("[title]")?.getAttribute("title"));
const context = (id: string) => {
  fireEvent.mouseDown(row(id), { button: 2 });
  fireEvent.contextMenu(row(id));
};
const treeRows = () => screen.getAllByRole("treeitem").map((item) => item.textContent ?? "");
// jsdom has no elementFromPoint; the drop target is found through it.
const pointAt = (el: Element) => {
  const original = document.elementFromPoint;
  document.elementFromPoint = () => el;
  return () => {
    document.elementFromPoint = original;
  };
};

let dispose: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(actions, "executeAction");
  editor.active = undefined;
  editor.tabInput = undefined;
  vi.mocked(confirmChecked).mockResolvedValue({ checked: false });
  useAgents.setState({
    loaded: true,
    error: null,
    tasks: new Map([task("one"), task("two"), task("three"), task("four")].map((t) => [t.id, t])),
    organize: { groups: [], groupOf: {}, pinned: [] },
    organizeRoot: null,
    docked: null,
    homeOpen: false,
    sessionLocation: "editor",
    entries: new Map(),
    changes: new Map(),
    unread: new Set(),
  });
  setTaskListOptions({ filter: "all" });
  // Most of these tests drive the Status view's tree; the Work view has its own block below.
  setAgentsListView("status");
  dispose = registerActions(taskActions);
});
afterEach(() => {
  dispose();
  hideContextMenu();
  vi.restoreAllMocks();
});

function setup() {
  render(
    <>
      <AgentsHeaderActions />
      <AgentsView />
      <ContextMenuHost />
    </>,
  );
}

it("removes the redundant Automations header button and opens Agent Settings from the gear", () => {
  const settings = vi.fn();
  const unregister = registerActions([{ id: "file.settings", title: "Settings…", run: settings }]);
  try {
    const { container } = render(<AgentsHeaderActions />);
    expect(container.querySelectorAll("button")).toHaveLength(2);
    const gear = screen.getByRole("button", { name: "Agent Settings" });
    expect(gear).toHaveAttribute("data-tooltip", "Agent Settings");
    fireEvent.click(gear);
    expect(actions.executeAction).toHaveBeenCalledWith("file.settings", REGISTRY_PAGE);
  } finally {
    unregister();
  }
});

describe("Agents selection", () => {
  it.each([SESSION_KIND, "file"])("right-clicking a task keeps the current %s view open", (kind) => {
    editor.active = { kind, key: "current", data: { task: "one" } };
    setup();
    context("two");
    expect(screen.getByRole("menuitem", { name: "Rename…" })).toBeTruthy();
    expect(selectedTasks()).toEqual(["two"]);
    expect(openTask).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(openTask).not.toHaveBeenCalled();
  });

  it("preserves a multi-selection when opening its context menu without activating a task", () => {
    setup();
    select("one");
    select("three", { shiftKey: true });
    vi.mocked(openTask).mockClear();
    context("two");
    expect(selectedTasks()).toEqual(["one", "two", "three"]);
    expect(screen.getByRole("menuitem", { name: /^Delete \(3\)…/ })).toBeTruthy();
    expect(openTask).not.toHaveBeenCalled();
  });

  it("treats macOS Control-click as a context menu without opening the task", () => {
    const os = usePlatform.getState().os;
    usePlatform.setState({ os: "macos" });
    try {
      setup();
      fireEvent.mouseDown(row("two"), { button: 0, ctrlKey: true });
      fireEvent.contextMenu(row("two"), { button: 0, ctrlKey: true });
      expect(screen.getByRole("menuitem", { name: "Rename…" })).toBeTruthy();
      expect(openTask).not.toHaveBeenCalled();
    } finally {
      usePlatform.setState({ os });
    }
  });

  it("extends and shrinks a range without opening its lead or losing selection to an editor echo", () => {
    setup();
    select("one");
    select("three", { shiftKey: true });
    expect(selectedTasks()).toEqual(["one", "two", "three"]);
    expect(openTask).toHaveBeenCalledTimes(1);
    act(() => editor.listener?.({ kind: SESSION_KIND, key: "one", data: { task: "one" } }));
    expect(selectedTasks()).toEqual(["one", "two", "three"]);
    select("two", { shiftKey: true });
    expect(selectedTasks()).toEqual(["one", "two"]);
    select("four");
    expect(selectedTasks()).toEqual(["four"]);
  });

  it("keeps the initial active task as the anchor for repeated keyboard extension", () => {
    editor.active = { kind: SESSION_KIND, key: "one", data: { task: "one" } };
    setup();
    const tree = screen.getByRole("tree");
    fireEvent.keyDown(tree, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(tree, { key: "ArrowDown", shiftKey: true });
    expect(selectedTasks()).toEqual(["one", "two", "three"]);
    expect(openTask).not.toHaveBeenCalled();
  });

  it.each([
    { os: "macos", modifier: "metaKey" },
    { os: "windows", modifier: "ctrlKey" },
    { os: "linux", modifier: "ctrlKey" },
  ])("toggles individual tasks with $modifier on $os", ({ os, modifier }) => {
    const previousOs = usePlatform.getState().os;
    usePlatform.setState({ os });
    try {
      setup();
      select("one");
      select("three", { [modifier]: true });
      expect(selectedTasks()).toEqual(["one", "three"]);
      select("three", { [modifier]: true });
      expect(selectedTasks()).toEqual(["one"]);
      expect(openTask).toHaveBeenCalledTimes(1);
    } finally {
      usePlatform.setState({ os: previousOs });
    }
  });
});

describe("Agents docked view", () => {
  it("opens session history on demand and closes it after switching tasks", () => {
    useAgents.setState({ docked: "one" });
    setup();
    expect(screen.getByTestId("docked-session")).toBeTruthy();
    expect(openTask).not.toHaveBeenCalled();
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Agent sessions" }));
    fireEvent.click(within(screen.getByRole("tree", { name: "Agent tasks" })).getByText("two"));
    expect(screen.queryByRole("dialog", { name: "Agent sessions" })).toBeNull();
    expect(actions.executeAction).toHaveBeenCalledWith("agents.openTask", "two");
    expect(openTask).toHaveBeenCalledWith("two");
  });

  it("lets keyboard users browse history before confirming a session", () => {
    useAgents.setState({ docked: "one" });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Agent sessions" }));
    const tree = screen.getByRole("tree", { name: "Agent tasks" });
    fireEvent.keyDown(tree, { key: "ArrowDown" });
    expect(screen.getByRole("dialog", { name: "Agent sessions" })).toBeTruthy();
    expect(openTask).not.toHaveBeenCalled();
    fireEvent.keyDown(tree, { key: "Enter" });
    expect(openTask).toHaveBeenCalledWith("two");
    expect(screen.queryByRole("dialog", { name: "Agent sessions" })).toBeNull();
  });

  it("includes the current session in history and keeps the conversation mounted", () => {
    useAgents.setState({ docked: "one" });
    setup();
    const session = screen.getByTestId("docked-session");
    fireEvent.click(screen.getByRole("button", { name: "Agent sessions" }));
    const tree = within(screen.getByRole("tree", { name: "Agent tasks" }));
    expect(tree.getByText("one")).toBeTruthy();
    expect(tree.getByText("two")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    expect(screen.getByTestId("docked-session")).toBe(session);
  });

  it("stops being the focused task list when a docked conversation takes its place", () => {
    setup();
    screen.getByRole("tree", { name: "Agent tasks" }).focus();
    expect(getContext().agentTaskListFocus).toBe(true);
    act(() => useAgents.setState({ docked: "one" }));
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    expect(getContext().agentTaskListFocus).toBe(false);
  });

  it("stops being the focused task list when picking a session closes the history", () => {
    useAgents.setState({ docked: "one" });
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Agent sessions" }));
    const tree = screen.getByRole("tree", { name: "Agent tasks" });
    tree.focus();
    expect(getContext().agentTaskListFocus).toBe(true);
    fireEvent.click(within(tree).getByText("two"));
    expect(screen.queryByRole("dialog", { name: "Agent sessions" })).toBeNull();
    expect(getContext().agentTaskListFocus).toBe(false);
  });

  it.each([
    ["row button", () => within(row("two") as HTMLElement).getByRole("button", { name: "Archive" }), ["one"]],
    ["search field", () => screen.getByLabelText("Search tasks"), []],
  ])(
    "stops being the focused task list when its focused %s is removed and focus moves on",
    (_, focused, left: string[]) => {
      const { container } = render(<button type="button">Elsewhere</button>);
      setup();
      const element = focused();
      act(() => element.focus());
      expect(getContext().agentTaskListFocus).toBe(true);
      act(() => useAgents.setState({ tasks: new Map(left.map((id) => [id, task(id)])) }));
      expect(element).not.toBeInTheDocument();
      act(() => container.querySelector("button")!.focus());
      expect(getContext().agentTaskListFocus).toBe(false);
    },
  );

  it("gives the whole tool window to the conversation when the docked task is the only one", () => {
    useAgents.setState({ tasks: new Map([task("one")].map((t) => [t.id, t])), docked: "one" });
    setup();
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    expect(screen.getByTestId("docked-session")).toBeTruthy();
  });

  it("offers placement in the Agents options menu, checked by the current one", () => {
    useAgents.setState({ sessionLocation: "toolWindow" });
    const { result } = renderHook(() => useAgentsHeaderMenu());
    expect(result.current).toEqual([
      { kind: "action", action: "agents.useToolWindow", icon: "", checked: true },
      { kind: "action", action: "agents.useEditor", icon: "", checked: false },
      { kind: "separator" },
      { kind: "action", action: "agents.automations", label: "Automations…", icon: "clock" },
      {
        kind: "item",
        id: "automated-runs-filter",
        label: "Automated Runs",
        submenu: [
          {
            kind: "action",
            action: "agents.automatedRunsAttention",
            label: "Latest & Active",
            icon: "",
            checked: true,
          },
          {
            kind: "action",
            action: "agents.automatedRunsAll",
            label: "Show All",
            icon: "",
            checked: false,
          },
          {
            kind: "action",
            action: "agents.automatedRunsHidden",
            label: "Hide All",
            icon: "",
            checked: false,
          },
        ],
      },
      { kind: "separator" },
      { kind: "action", action: "agents.newTaskGroup", label: "New Group…", icon: "plus" },
      { kind: "action", action: "agents.importSessions", icon: "download" },
    ]);
  });

  it("lists Import Sessions in Find Action", () => {
    const action = taskActions.find((a) => a.id === "agents.importSessions");
    expect(action?.title).toBe("Import Sessions…");
    expect(action?.hidden).toBeFalsy();
    expect(action?.when).toBe("projectOpen");
    act(() => void action?.run({} as never));
    expect(useAgents.getState().importOpen).toBe(true);
    act(() => useAgents.setState({ importOpen: false }));
  });

  it("opens tabs as usual without a docked conversation", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Open in Editor" })).toBeNull();
    select("two");
    expect(openTask).toHaveBeenCalledWith("two", { focus: false });
    expect(dockTask).not.toHaveBeenCalled();
  });

  it("keeps focus in the list when a click opens a task, so Delete deletes that task", async () => {
    setup();
    const tree = screen.getByRole("tree", { name: "Agent tasks" });
    tree.focus();
    select("two");
    expect(openTask).toHaveBeenCalledWith("two", { focus: false });
    // The shortcut runs the action without an argument: it takes the list's selection.
    await taskActions.find((a) => a.id === "agents.deleteTasks")!.run({ ctx: {}, arg: undefined });
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("two", false));
  });
});

describe("Agents bulk actions", () => {
  it("deletes the right-clicked selection after one confirmation, excluding group headers", async () => {
    const tasks = [task("one", "running"), task("two"), task("three")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    setup();
    select("one");
    select("three", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete \(3\)…/ }));
    await waitFor(() => expect(deleteTask).toHaveBeenCalledTimes(3));
    expect(confirmChecked).toHaveBeenCalledTimes(1);
    expect(confirmChecked).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("3 agent tasks") }),
    );
    expect(vi.mocked(deleteTask).mock.calls).toEqual([
      ["one", false],
      ["two", false],
      ["three", false],
    ]);
  });

  it("right-clicking outside the selection targets only that task", async () => {
    setup();
    select("one");
    select("two", { shiftKey: true });
    context("four");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete…/ }));
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("four", false));
  });

  it("archives only eligible tasks in a mixed selection", async () => {
    const tasks = [task("one", "running"), task("two"), task("three", "archived")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    setup();
    fireEvent.click(screen.getByRole("button", { name: /^Archived/ }));
    select("one");
    select("three", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Archive \(1\)/ }));
    await waitFor(() => expect(archiveTask).toHaveBeenCalledExactlyOnceWith("two"));
  });

  it("unarchives only archived tasks in a mixed selection", async () => {
    const tasks = [task("one"), task("two", "archived"), task("three", "archived")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    setup();
    fireEvent.click(screen.getByRole("button", { name: /^Archived/ }));
    select("one");
    select("three", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: "Unarchive (2)" }));
    await waitFor(() => expect(unarchiveTask).toHaveBeenCalledTimes(2));
    expect(vi.mocked(unarchiveTask).mock.calls).toEqual([["two"], ["three"]]);
  });

  it("cancels the whole batch", async () => {
    vi.mocked(confirmChecked).mockResolvedValue(null);
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(deleteTask).not.toHaveBeenCalled();
  });

  it.each([false, true])("applies worktree cleanup (%s) only to worktree tasks", async (checked) => {
    const tasks = [task("one"), task("two", "ready", "worktree")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    vi.mocked(confirmChecked).mockResolvedValue({ checked });
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(vi.mocked(deleteTask).mock.calls).toEqual([
      ["one", false],
      ["two", checked],
    ]);
  });

  it("continues after an error and reports the failed task", async () => {
    vi.mocked(deleteTask).mockRejectedValueOnce(new Error("Cannot remove worktree"));
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(deleteTask).toHaveBeenCalledTimes(2);
    expect(showError).toHaveBeenCalledWith("Cannot delete agent tasks", "one: Cannot remove worktree");
  });
});

describe("Agents task menu", () => {
  it.each([null, "one"])("keeps placement out of session menus (docked: %s)", (docked) => {
    useAgents.setState({ docked });
    const menu = taskMenu([useAgents.getState().tasks.get("one")!]);
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "agents.dockTask" }));
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "agents.undockTask" }));
    // A click opens the task: the menu doesn't repeat it.
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "agents.openTask" }));
    expect(menu).toContainEqual(expect.objectContaining({ action: "agents.renameTask" }));
  });

  it("orders the single-task menu: pin, rename, unread; fork, group; archive, archive below, delete", () => {
    const one = useAgents.getState().tasks.get("one")!;
    const two = useAgents.getState().tasks.get("two")!;
    const menu = taskMenu([{ ...one, capabilities: { fork: true } }], [two]);
    const names = menu.map((item) =>
      item.kind === "separator" ? "-" : "action" in item ? item.action : (item as { id?: string }).id,
    );
    expect(names).toEqual([
      "agents.pinTasks",
      "agents.renameTask",
      "agents.markTasksUnread",
      "-",
      "agents.forkTask",
      "move-to-group",
      "-",
      "agents.archiveTasks",
      "archive-below",
      "agents.deleteTasks",
    ]);
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "terminal.openAt" }));
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "agents.moveToNewWindow" }));
  });

  it("marks tasks unread, then offers to mark them read", async () => {
    await taskActions.find((action) => action.id === "agents.markTasksUnread")!.run({ ctx: {}, arg: ["one"] });
    expect(useAgents.getState().unread.has("one")).toBe(true);
    const menu = taskMenu([useAgents.getState().tasks.get("one")!]);
    expect(menu).toContainEqual(expect.objectContaining({ action: "agents.markTasksRead", label: "Mark as Read" }));
    await taskActions.find((action) => action.id === "agents.markTasksRead")!.run({ ctx: {}, arg: ["one"] });
    expect(useAgents.getState().unread.has("one")).toBe(false);
  });
});

describe("Agents drag & drop", () => {
  it("docks a session editor tab dropped on the tool window and highlights while it hovers", () => {
    editor.tabInput = (paneId, tabId) =>
      paneId === "p" && tabId === "t" ? { kind: SESSION_KIND, key: "agent:one", data: { task: "one" } } : null;
    setup();
    const view = document.querySelector(`.${styles.view}`)!;
    const restore = pointAt(view);
    try {
      const session = dragSession({ type: EDITOR_TAB_MIME, payload: JSON.stringify({ paneId: "p", tabId: "t" }) });
      act(() => session.move(10, 10));
      expect(view.className).toContain(styles.dropTarget);
      act(() => session.drop(10, 10));
      expect(actions.executeAction).toHaveBeenCalledWith("agents.dockTask", "one");
      expect(dockTask).toHaveBeenCalledWith("one");
      expect(view.className).not.toContain(styles.dropTarget);
    } finally {
      restore();
    }
  });

  it("ignores editor tab drags that are not agent sessions", () => {
    editor.tabInput = () => null;
    setup();
    const view = document.querySelector(`.${styles.view}`)!;
    const restore = pointAt(view);
    try {
      const session = dragSession({ type: EDITOR_TAB_MIME, payload: JSON.stringify({ paneId: "p", tabId: "t" }) });
      act(() => session.move(10, 10));
      expect(view.className).not.toContain(styles.dropTarget);
      act(() => session.drop(10, 10));
      expect(dockTask).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});

describe("Agents pinned and grouped tasks", () => {
  const frontend = { id: "g1", name: "Frontend" };

  it("pins a task above the groups, and unpins it from the same menu", async () => {
    setup();
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
    await waitFor(() => expect(useAgents.getState().organize.pinned).toEqual(["two"]));
    const rows = treeRows();
    expect(rows[0]).toContain("Pinned");
    expect(rows[1]).toContain("two");
    // Pinned tasks are out of their status group.
    expect(rows.filter((text) => text.includes("two"))).toHaveLength(1);

    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));
    await waitFor(() => expect(useAgents.getState().organize.pinned).toEqual([]));
    expect(treeRows().some((text) => text.includes("Pinned"))).toBe(false);
  });

  it("pins from the row's hover button without selecting or opening the task", async () => {
    setup();
    select("one");
    vi.mocked(openTask).mockClear();
    const pin = within(row("two") as HTMLElement).getByRole("button", { name: "Pin" });
    fireEvent.mouseDown(pin, { button: 0 });
    fireEvent.click(pin);
    fireEvent.doubleClick(pin);
    await waitFor(() => expect(useAgents.getState().organize.pinned).toEqual(["two"]));
    expect(selectedTasks()).toEqual(["one"]);
    expect(openTask).not.toHaveBeenCalled();
  });

  it("filters every section by the search, archived ones included, and highlights the match", () => {
    const tasks = useAgents.getState().tasks;
    const rename = (id: string, title: string, status: AgentTask["status"] = "ready") =>
      tasks.set(id, { ...tasks.get(id)!, title, status });
    rename("one", "Fix the lexer");
    rename("two", "Refactor parser");
    rename("three", "Lexer cleanup", "archived");
    useAgents.setState({ tasks: new Map(tasks), organize: { groups: [frontend], groupOf: { two: "g1" }, pinned: [] } });
    setup();
    const field = screen.getByLabelText("Search tasks");
    fireEvent.change(field, { target: { value: "lxr" } });
    const rows = treeRows();
    expect(rows.some((text) => text.includes("Fix the lexer"))).toBe(true);
    // Archived is collapsed by default; a search looks inside it.
    expect(rows.some((text) => text.includes("Lexer cleanup"))).toBe(true);
    // The user group has no match: it goes.
    expect(rows.some((text) => text.includes("Frontend") || text.includes("Refactor parser"))).toBe(false);
    const lexer = screen.getAllByRole("treeitem").find((item) => item.textContent?.includes("Fix the lexer"))!;
    expect([...lexer.querySelectorAll("mark")].map((m) => m.textContent).join("")).toBe("lxr");

    fireEvent.change(field, { target: { value: "nothing like it" } });
    expect(screen.getByText("No matching tasks")).toBeInTheDocument();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(treeRows().some((text) => text.includes("Frontend"))).toBe(true);
  });

  it("shows a user group above the status groups, without its tasks in them too", () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: { two: "g1" }, pinned: [] } });
    setup();
    const rows = treeRows();
    expect(rows[0]).toContain("Frontend");
    expect(rows[1]).toContain("two");
    expect(rows.filter((text) => text.includes("two"))).toHaveLength(1);
    // The others stay under their status group.
    expect(rows.some((text) => text.includes("one"))).toBe(true);
  });

  it("offers the groups, a new one and a way out in the Group submenu", () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: { two: "g1" }, pinned: [] } });
    const menu = taskMenu([useAgents.getState().tasks.get("two")!]);
    const move = menu.find((item) => "label" in item && item.label === "Group");
    expect(move).toBeDefined();
    const submenu = (move as { submenu: { label?: string; checked?: boolean }[] }).submenu;
    expect(submenu.map((item) => item.label ?? "separator")).toEqual([
      "Frontend",
      "separator",
      "New Group…",
      "No Group",
    ]);
    expect(submenu[0]).toMatchObject({ checked: true });
  });

  it("moves a pinned task into a group, out of the pinned section", () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: {}, pinned: ["two"] } });
    const menu = taskMenu([useAgents.getState().tasks.get("two")!]);
    const move = menu.find((item) => "label" in item && item.label === "Group") as {
      submenu: { label?: string; run?: () => void }[];
    };
    act(() => move.submenu.find((item) => item.label === "Frontend")!.run!());
    expect(useAgents.getState().organize.groupOf.two).toBe("g1");
    expect(useAgents.getState().organize.pinned).toEqual([]);
  });

  it("creates a group with the selected tasks", async () => {
    vi.mocked(promptInput).mockResolvedValueOnce("Docs");
    await taskActions.find((action) => action.id === "agents.newTaskGroup")!.run({ ctx: {}, arg: ["two"] });
    const { organize } = useAgents.getState();
    expect(organize.groups.map((group) => group.name)).toEqual(["Docs"]);
    expect(organize.groupOf.two).toBe(organize.groups[0]!.id);
    expect(promptInput).toHaveBeenCalledWith(expect.objectContaining({ title: "New Group" }));
  });

  it("removes a group from its row menu, returning its tasks to the status groups", async () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: { two: "g1" }, pinned: [] } });
    setup();
    const groupRow = screen.getByText("Frontend").closest('[role="treeitem"]')!;
    fireEvent.mouseDown(groupRow, { button: 2 });
    fireEvent.contextMenu(groupRow);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove Group" }));
    await waitFor(() => expect(useAgents.getState().organize.groups).toEqual([]));
    expect(useAgents.getState().organize.groupOf).toEqual({});
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Remove Group" }));
    await waitFor(() => expect(screen.queryByText("Frontend")).toBeNull());
  });

  it("renames a group from its row menu, trimming the name given", async () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: {}, pinned: [] } });
    setup();
    vi.mocked(promptInput).mockResolvedValueOnce(" Web ");
    const groupRow = screen.getByText("Frontend").closest('[role="treeitem"]')!;
    fireEvent.mouseDown(groupRow, { button: 2 });
    fireEvent.contextMenu(groupRow);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename Group…" }));
    await waitFor(() => expect(useAgents.getState().organize.groups[0]!.name).toBe("Web"));
    expect(screen.getByText("Web")).toBeTruthy();
  });

  it("puts a task dropped on a group header into that group", () => {
    useAgents.setState({ organize: { groups: [frontend], groupOf: {}, pinned: [] } });
    setup();
    const restore = pointAt(screen.getByText("Frontend"));
    try {
      const session = dragSession({ type: TASK_DRAG, payload: "two" });
      act(() => session.move(10, 10));
      act(() => session.drop(10, 10));
      expect(useAgents.getState().organize.groupOf.two).toBe("g1");
    } finally {
      restore();
    }
  });

  it("pins a task dropped on the pinned header", () => {
    useAgents.setState({ organize: { groups: [], groupOf: {}, pinned: ["one"] } });
    setup();
    const restore = pointAt(screen.getByText("Pinned"));
    try {
      const session = dragSession({ type: TASK_DRAG, payload: "two" });
      act(() => session.move(10, 10));
      act(() => session.drop(10, 10));
      expect(useAgents.getState().organize.pinned).toEqual(["one", "two"]);
    } finally {
      restore();
    }
  });

  const dropOnRow = (target: Element, type: string, payload: string, position: "before" | "after") => {
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 124,
      left: 0,
      right: 200,
      width: 200,
      height: 24,
      x: 0,
      y: 100,
      toJSON: () => {},
    });
    const y = position === "before" ? 104 : 120;
    const restore = pointAt(target);
    try {
      const session = dragSession({ type, payload });
      act(() => session.move(10, y));
      const indicator = target.className;
      act(() => session.drop(10, y));
      return indicator;
    } finally {
      restore();
    }
  };

  it("keeps Pinned and active status groups stable when activity timestamps change", () => {
    const tasks = new Map(
      [
        { ...task("pin-first"), createdMs: 10, updatedMs: 10 },
        { ...task("pin-second"), createdMs: 20, updatedMs: 20 },
        { ...task("ready-new"), createdMs: 40, updatedMs: 40 },
        { ...task("ready-old"), createdMs: 30, updatedMs: 30 },
      ].map((t) => [t.id, t]),
    );
    useAgents.setState({ tasks, organize: { groups: [], groupOf: {}, pinned: ["pin-first", "pin-second"] } });
    setup();

    const visibleIds = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-tree-key]"))
        .map((el) => el.dataset.treeKey)
        .filter((k) => k && !k.startsWith("g:") && k !== "pinned");

    expect(visibleIds()).toEqual(["pin-first", "pin-second", "ready-new", "ready-old"]);

    // Activity updates on older/later-pinned tasks do not reshuffle either section.
    act(() => {
      const next = new Map(useAgents.getState().tasks);
      next.set("pin-second", { ...next.get("pin-second")!, updatedMs: 999 });
      next.set("ready-old", { ...next.get("ready-old")!, updatedMs: 999 });
      useAgents.setState({ tasks: next });
    });

    expect(visibleIds()).toEqual(["pin-first", "pin-second", "ready-new", "ready-old"]);
  });

  it("reorders tasks within a section by dragging before or after a sibling", () => {
    const tasks = new Map(
      [
        { ...task("one"), updatedMs: 40 },
        { ...task("two"), updatedMs: 30 },
        { ...task("three"), updatedMs: 20 },
      ].map((t) => [t.id, t]),
    );
    useAgents.setState({ tasks, organize: { groups: [], groupOf: {}, pinned: [] } });
    setup();

    const indicatorBefore = dropOnRow(row("one"), TASK_DRAG, "three", "before");
    expect(indicatorBefore).toContain(styles.dropBefore);
    expect(
      treeRows()
        .slice(1)
        .map((t) => t.replace(/\d+[smhd]|now/g, "").trim()),
    ).toEqual(["three", "one", "two"]);

    // Updating activity later keeps the manual order intact.
    act(() => {
      const next = new Map(useAgents.getState().tasks);
      next.set("two", { ...next.get("two")!, updatedMs: 999 });
      useAgents.setState({ tasks: next });
    });
    expect(
      treeRows()
        .slice(1)
        .map((t) => t.replace(/\d+[smhd]|now/g, "").trim()),
    ).toEqual(["three", "one", "two"]);

    const indicatorAfter = dropOnRow(row("two"), TASK_DRAG, "three", "after");
    expect(indicatorAfter).toContain(styles.dropAfter);
    expect(
      treeRows()
        .slice(1)
        .map((t) => t.replace(/\d+[smhd]|now/g, "").trim()),
    ).toEqual(["one", "two", "three"]);
  });

  it("places a task at the exact slot when dragged across Pinned, custom, and matching status groups", () => {
    const tasks = new Map(
      [
        { ...task("one"), updatedMs: 40 },
        { ...task("two"), updatedMs: 30 },
        { ...task("three"), updatedMs: 20 },
        { ...task("run", "running"), updatedMs: 50 },
      ].map((t) => [t.id, t]),
    );
    useAgents.setState({ tasks, organize: { groups: [frontend], groupOf: {}, pinned: ["one"] } });
    setup();

    // Drag `three` before `one` in Pinned -> pins `three` above `one`.
    dropOnRow(row("one"), TASK_DRAG, "three", "before");
    expect(useAgents.getState().organize.pinned).toEqual(["one", "three"]);
    expect(useAgents.getState().organize.order?.pinned).toEqual(["three", "one"]);

    // Drag `three` back onto `Ready to Review` after `two` -> unpins `three` and places it after `two`.
    dropOnRow(row("two"), TASK_DRAG, "three", "after");
    expect(useAgents.getState().organize.pinned).toEqual(["one"]);
    expect(useAgents.getState().organize.order?.["g:ready"]).toEqual(["two", "three"]);

    // Dragging a `running` task onto a `ready` row is rejected.
    const rejected = dropOnRow(row("two"), TASK_DRAG, "run", "before");
    expect(rejected).not.toContain(styles.dropBefore);
    expect(useAgents.getState().organize.order?.["g:ready"]).toEqual(["two", "three"]);

    // Dropping a pinned `ready` task onto the `Ready to Review` header returns it to the status group.
    const restore = pointAt(screen.getByText("Ready to Review"));
    try {
      const session = dragSession({ type: TASK_DRAG, payload: "one" });
      act(() => session.move(10, 10));
      act(() => session.drop(10, 10));
      expect(useAgents.getState().organize.pinned).toEqual([]);
    } finally {
      restore();
    }
  });

  it("disables row reordering while searching", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Search tasks"), { target: { value: "o" } });
    const oneRow = document.querySelector('[data-tree-key="one"]')!;
    const indicator = dropOnRow(oneRow, TASK_DRAG, "two", "before");
    expect(indicator).not.toContain(styles.dropBefore);
    expect(useAgents.getState().organize.order).toBeUndefined();
  });

  it("reorders custom groups by dragging a group header before or after another", () => {
    const backend = { id: "g2", name: "Backend" };
    useAgents.setState({ organize: { groups: [frontend, backend], groupOf: {}, pinned: [] } });
    setup();

    const frontendRow = screen.getByText("Frontend").closest('[role="treeitem"]')!;
    const indicator = dropOnRow(frontendRow, GROUP_DRAG, "g2", "before");
    expect(indicator).toContain(styles.dropBefore);
    expect(useAgents.getState().organize.groups.map((g) => g.id)).toEqual(["g2", "g1"]);
  });

  it("opens a task only on click release, not when starting a drag", () => {
    setup();
    const target = row("one");
    const sourceSpan = within(row("two") as HTMLElement)
      .getByText("two")
      .closest(`.${styles.row}`)!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 124,
      left: 0,
      right: 200,
      width: 200,
      height: 24,
      x: 0,
      y: 100,
      toJSON: () => {},
    });
    const restore = pointAt(target);
    try {
      // Pressing and dragging `two` onto `one` must not open `two`, even if the browser fires a click after drop.
      fireEvent.pointerDown(sourceSpan, { button: 0, clientX: 10, clientY: 130 });
      fireEvent.mouseDown(row("two"), { button: 0 });
      expect(openTask).not.toHaveBeenCalled();
      fireEvent.pointerMove(window, { buttons: 1, clientX: 10, clientY: 104 });
      fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 104 });
      fireEvent.click(sourceSpan, { button: 0 });
      expect(openTask).not.toHaveBeenCalled();
      expect(useAgents.getState().organize.order?.["g:ready"]?.[0]).toBe("two");
    } finally {
      restore();
    }

    // A normal press + release without dragging opens the task on click.
    fireEvent.pointerDown(sourceSpan, { button: 0, clientX: 10, clientY: 104 });
    fireEvent.mouseDown(row("two"), { button: 0 });
    expect(openTask).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 104 });
    fireEvent.click(sourceSpan, { button: 0 });
    expect(openTask).toHaveBeenCalledWith("two", { focus: false });
  });
});

describe("Agents Automations group", () => {
  afterEach(() => {
    useAutomations.setState({
      loaded: false,
      automatedRunFilter: "attention",
      snapshot: structuredClone(EMPTY_AUTOMATION_SNAPSHOT),
    });
  });

  it("separates automated tasks into Automations, escalates urgent runs with clock cue, normalizes titles, and tags detached sessions", () => {
    const now = Date.now();
    const manualRun = task("m-run", "running");
    const manualReady = task("m-ready", "ready");
    const autoAsk: AgentTask = {
      ...task("a-ask", "needsInput"),
      title: "PR Labeler (#1)",
      automation: {
        automationId: "auto-labeler",
        automationName: "PR Labeler",
        runId: "r-3",
        runNumber: 3,
        triggerSummary: "Weekdays 09:00",
      },
    };
    const autoFarm: AgentTask = {
      ...task("a-farm", "running"),
      title: "Daily Farm (#1)",
      updatedMs: now - 10_000,
      automation: {
        automationId: "auto-farm",
        automationName: "Daily Farm",
        runId: "r-4",
        runNumber: 4,
        triggerSummary: "One-shot",
      },
    };
    const autoDetached: AgentTask = {
      ...task("a-detached", "ready"),
      title: "Old Canary (#2)",
      updatedMs: now - 60_000,
      automation: {
        automationId: "auto-deleted",
        automationName: "Old Canary",
        runId: "r-2",
        runNumber: 2,
        triggerSummary: "One-shot",
      },
    };

    useAgents.setState({
      tasks: new Map([manualRun, manualReady, autoAsk, autoFarm, autoDetached].map((t) => [t.id, t])),
    });
    useAutomations.setState({
      loaded: true,
      automatedRunFilter: "attention",
      snapshot: {
        ...structuredClone(EMPTY_AUTOMATION_SNAPSHOT),
        automations: [
          {
            id: "auto-farm",
            name: "Daily Farm",
            enabled: true,
            prompt: { text: "farm", files: [], images: [] },
            workspace: { kind: "chatOnly" },
            continuity: "sameTask",
            provider: "copilot",
            config: [],
            permissions: "allowAll",
            trigger: { kind: "oneShot", runAtMs: now - 1000 },
            allowAgentSchedule: true,
            nextRunMs: now + 3_600_000,
            nextRunOverrideMs: now + 3_600_000,
            runCount: 4,
            unreadRuns: 0,
            createdMs: now - 10_000,
            updatedMs: now - 5_000,
          },
          {
            id: "auto-labeler",
            name: "PR Labeler",
            enabled: true,
            prompt: { text: "label", files: [], images: [] },
            workspace: { kind: "chatOnly" },
            continuity: "sameTask",
            provider: "claude",
            config: [],
            permissions: "assisted",
            trigger: { kind: "weekdays", hour: 9, minute: 0, timeZone: "UTC" },
            allowAgentSchedule: false,
            runCount: 3,
            unreadRuns: 1,
            createdMs: now - 10_000,
            updatedMs: now - 5_000,
          },
        ],
      },
    });
    setup();

    const rows = treeRows();
    // Escalated automated task sits in Needs Input; manual tasks stay in Running / Ready to Review;
    // running & ready automated tasks sit in dedicated Automations group.
    expect(rows.findIndex((r) => r.startsWith("Needs Input"))).toBeLessThan(
      rows.findIndex((r) => r.startsWith("Running")),
    );
    expect(rows.findIndex((r) => r.startsWith("Ready to Review"))).toBeLessThan(
      rows.findIndex((r) => r.startsWith("Automations")),
    );

    // Normalized live #runNumber (no stale "(#1)") and Automated clock cue on escalated row.
    const askRow = document.querySelector<HTMLElement>('[data-tree-key="a-ask"]')!;
    expect(askRow.textContent).toContain("PR Labeler");
    expect(askRow.textContent).toContain("#3");
    expect(askRow.textContent).not.toContain("(#1)");
    expect(within(askRow).getByLabelText("Automated")).toBeTruthy();

    const farmRow = document.querySelector<HTMLElement>('[data-tree-key="a-farm"]')!;
    expect(farmRow.textContent).toContain("Daily Farm");
    expect(farmRow.textContent).toContain("#4");
    expect(farmRow.textContent).not.toContain("(#1)");
    expect(within(farmRow).queryByLabelText("Automated")).toBeNull();

    // Detached tag appears only for orphaned automated tasks.
    const detachedRow = document.querySelector<HTMLElement>('[data-tree-key="a-detached"]')!;
    expect(detachedRow.textContent).toContain("Detached");
    expect(farmRow.textContent).not.toContain("Detached");

    // Live automated row menu offers Open Automation + Pause Schedule; detached row omits them.
    const farmMenu = taskMenu([autoFarm]);
    expect(farmMenu).toContainEqual(expect.objectContaining({ id: "automation:open", label: "Open Automation" }));
    expect(farmMenu).toContainEqual(expect.objectContaining({ id: "automation:toggle", label: "Pause Schedule" }));
    const detachedMenu = taskMenu([autoDetached]);
    expect(detachedMenu).not.toContainEqual(expect.objectContaining({ id: "automation:open" }));
  });
});

describe("Agents Work view", () => {
  beforeEach(() => {
    useWorkItemUi.setState({ views: {}, page: null, switcher: { open: false, anchor: null }, previous: null });
    useAgents.setState({
      tasks: new Map(
        [
          task("Fix the recompile check", "ready", "worktree"),
          task("Review PR", "running"),
          task("Pick a stack", "needsInput"),
          task("Loose idea"),
        ].map((t, i) => {
          const branch = ["agent/8423-recompile", "agent/8423-review", "eng-212-stack", null][i]!;
          return [t.id, { ...t, branch, createdMs: i, updatedMs: 10 - i }] as const;
        }),
      ),
    });
    useProject.setState({ project: { root: "/project" } as never });
  });
  afterEach(() => useProject.setState({ project: null }));
  const workItems = () => [
    ...screen.getByRole("list", { name: "Work items" }).querySelectorAll<HTMLElement>(":scope > section"),
  ];

  it("is the default view, grouping sessions by work item with Not linked yet last", () => {
    setup();
    expect(screen.getByRole("radio", { name: "Work" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    const items = workItems();
    expect(items.map((i) => i.getAttribute("aria-label"))).toEqual(["ENG-212", "#8423", "Loose idea"]);
    const recompile = within(items[1]!);
    expect(recompile.getByTitle("Fix the recompile check")).toBeTruthy();
    expect(recompile.getByTitle("Review PR")).toBeTruthy();
    expect(within(items[2]!).getByText("Not linked yet")).toBeTruthy();
  });

  it("keeps today's list as the Status view and remembers the choice", () => {
    setup();
    fireEvent.click(screen.getByRole("radio", { name: "Status" }));
    expect(screen.getByRole("tree", { name: "Agent tasks" })).toBeTruthy();
    expect(useWorkItemUi.getState().views["/project"]).toBe("status");
  });

  it("puts what waits on the user on top, with the action that answers it", () => {
    setup();
    const strip = screen.getByRole("region", { name: "Needs you" });
    expect(strip.textContent).toContain("ENG-212 · Waiting for your answer");
    fireEvent.click(within(strip).getByRole("button", { name: "Answer" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.openTask", "Pick a stack");
  });

  it("opens a session of the window's own folder in place", async () => {
    setup();
    fireEvent.click(within(workItems()[1]!).getByTitle("Review PR"));
    await waitFor(() => expect(openTask).toHaveBeenCalledWith("Review PR"));
    expect(actions.executeAction).not.toHaveBeenCalledWith("file.openProjectPath", expect.anything());
  });

  it("filters work items by key, title and session", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Search work and tasks"), { target: { value: "eng-212" } });
    expect(workItems().map((i) => i.getAttribute("aria-label"))).toEqual(["ENG-212"]);
  });

  it("opens a work item's page from its details button and goes back", () => {
    setup();
    fireEvent.click(within(workItems()[1]!).getByRole("button", { name: "Work item details" }));
    expect(screen.getByText("Sessions")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New Session for #8423" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Switch to #8423" })).toBeTruthy();
    expect(screen.getByText("/project")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("list", { name: "Work items" })).toBeTruthy();
  });

  it("opens the item's session from its title instead of offering a new one", async () => {
    setup();
    const { openTask } = await import("./store");
    vi.mocked(openTask).mockClear();
    fireEvent.click(within(workItems()[1]!).getAllByRole("button")[0]!);
    await waitFor(() => expect(openTask).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "New Session for #8423" })).toBeNull();
  });

  it("heads a docked conversation with its work item and the switcher, leaving metrics to the status line", () => {
    useAgents.setState((s) => {
      const tasks = new Map(s.tasks);
      const t = tasks.get("Review PR")!;
      tasks.set(t.id, { ...t, usage: { used: 85_000, size: 100_000 } });
      return { tasks, docked: "Review PR" };
    });
    setup();
    const switcher = screen.getByRole("button", { name: "Switch Work Item: #8423 Review PR" });
    fireEvent.click(switcher);
    expect(useWorkItemUi.getState().switcher).toEqual({ open: true, anchor: switcher });
    expect(screen.queryByRole("group", { name: "Session metrics" })).toBeNull();
    expect(screen.queryByText("85% context")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(showTaskList).toHaveBeenCalled();
  });
});

describe("Agents task list filters and inline actions", () => {
  const permission = {
    type: "permission",
    id: 7,
    title: "Run migrations",
    command: "dotnet ef migrations add Ef10IndexNames",
    options: [
      { id: "allow", name: "Allow", kind: "allow_once" },
      { id: "always", name: "Always Allow", kind: "allow_always" },
      { id: "reject", name: "Reject", kind: "reject_once" },
    ],
    chosen: null,
  } as unknown as AgentEntry;
  const question = {
    type: "question",
    id: 1,
    title: "Which Azure region should preview environments run in?",
    questions: [],
    chosen: null,
  } as unknown as AgentEntry;
  const working = [
    { type: "user", text: "Go", attachments: [], sentMs: null },
    {
      type: "plan",
      items: [
        ...Array.from({ length: 5 }, () => ({ content: "done", status: "completed" })),
        { content: "next", status: "in_progress" },
        { content: "last", status: "pending" },
      ],
    },
    { type: "tool", id: "t1", kind: "edit", title: "Edit FeatureRegistrySyncTests.cs", status: "running" },
  ] as unknown as AgentEntry[];

  beforeEach(() => {
    const tasks = [
      { ...task("Upgrade EF Core", "needsInput"), provider: "claude" },
      task("Pick a region", "needsInput"),
      { ...task("Flaky tests", "failed"), error: "the agent can't read settings.json" },
      { ...task("PR comments"), interrupted: { reason: "restart", wasWaitingForInput: false } },
      task("Caching roadmap", "running"),
      task("Document the layout"),
      task("Old work", "archived"),
    ] as AgentTask[];
    useAgents.setState({
      tasks: new Map(tasks.map((t) => [t.id, t])),
      entries: new Map([
        ["Upgrade EF Core", [permission]],
        ["Pick a region", [question]],
        ["Caching roadmap", working],
      ]),
      changes: new Map([
        [
          "Document the layout",
          [
            { relPath: "a.md", added: 150, removed: 30 },
            { relPath: "b.md", added: 32, removed: 10 },
          ] as never,
        ],
      ]),
      unread: new Set(["Document the layout"]),
      providers: [{ id: "claude", name: "Claude Code" }] as never,
    });
  });
  const tree = () => screen.getByRole("tree", { name: "Agent tasks" });

  it("counts what waits for the user, runs and is ready, and filters the list to it", () => {
    setup();
    const tabs = within(screen.getByRole("tablist", { name: "Show tasks" }));
    expect(tabs.getByRole("tab", { name: "For you 4" })).toHaveAttribute("aria-selected", "false");
    expect(tabs.getByRole("tab", { name: "Running 1" })).toBeTruthy();
    expect(tabs.getByRole("tab", { name: "Review 1" })).toBeTruthy();
    expect(tabs.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(tabs.getByRole("tab", { name: "For you 4" }));
    expect(useTaskListOptions.getState().filter).toBe("forYou");
    const rows = treeRows();
    for (const title of ["Upgrade EF Core", "Pick a region", "Flaky tests", "PR comments"])
      expect(rows.some((text) => text.includes(title))).toBe(true);
    expect(rows.some((text) => text.includes("Caching roadmap") || text.includes("Document the layout"))).toBe(false);

    fireEvent.click(tabs.getByRole("tab", { name: "Review 1" }));
    expect(within(tree()).getByText("Document the layout")).toBeTruthy();
    expect(within(tree()).queryByText("Upgrade EF Core")).toBeNull();
  });

  it("says when a filter leaves nothing, with a way back to All", () => {
    useAgents.setState({ tasks: new Map([["one", task("one")]]) });
    setTaskListOptions({ filter: "running" });
    setup();
    expect(screen.getByText("No running tasks")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show All" }));
    expect(useTaskListOptions.getState().filter).toBe("all");
    expect(within(tree()).getByText("one")).toBeTruthy();
  });

  it("answers a pending command from its card without opening or selecting the task", async () => {
    setup();
    const card = row("Upgrade EF Core") as HTMLElement;
    expect(within(card).getByText("dotnet ef migrations add Ef10IndexNames")).toBeTruthy();
    vi.mocked(openTask).mockClear();
    const allow = within(card).getByRole("button", { name: "Allow Once" });
    fireEvent.mouseDown(allow, { button: 0 });
    fireEvent.click(allow);
    await waitFor(() => expect(respond).toHaveBeenCalledWith("Upgrade EF Core", 7, "allow"));
    fireEvent.click(within(card).getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(respond).toHaveBeenCalledWith("Upgrade EF Core", 7, "reject"));
    expect(openTask).not.toHaveBeenCalled();
    expect(selectedTasks()).toEqual([]);
    fireEvent.click(within(card).getByRole("button", { name: "Open" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.openTask", "Upgrade EF Core");
  });

  it("opens a question to answer it, and resumes or dismisses an interrupted task", () => {
    setup();
    const asking = within(row("Pick a region") as HTMLElement);
    expect(asking.getByText("Which Azure region should preview environments run in?")).toBeTruthy();
    fireEvent.click(asking.getByRole("button", { name: "Answer" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.openTask", "Pick a region");

    const interrupted = within(row("PR comments") as HTMLElement);
    expect(interrupted.getByText("Interrupted when OpenIDEA restarted.")).toBeTruthy();
    fireEvent.click(interrupted.getByRole("button", { name: "Resume" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.resumeTasks", ["PR comments"]);
    fireEvent.click(interrupted.getByRole("button", { name: "Dismiss" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.dismissInterrupted", ["PR comments"]);
  });

  it("shows why a task failed, with Open as there is no retry", () => {
    setup();
    const failed = within(row("Flaky tests") as HTMLElement);
    expect(failed.getByText("the agent can't read settings.json")).toBeTruthy();
    expect(failed.queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(failed.getByRole("button", { name: "Open" }));
    expect(actions.executeAction).toHaveBeenCalledWith("agents.openTask", "Flaky tests");
  });

  it("shows a running task's step and plan, and a ready task's diff", () => {
    setup();
    const running = row("Caching roadmap") as HTMLElement;
    expect(within(running).getByText("Edit FeatureRegistrySyncTests.cs")).toBeTruthy();
    expect(within(running).getByRole("progressbar", { name: "Plan 5/7" })).toHaveAttribute("aria-valuenow", "71");
    const ready = row("Document the layout") as HTMLElement;
    expect(ready.textContent).toContain("2 files +182 −40");
    expect(within(ready).getByText("Document the layout")).toHaveAttribute("data-unread");
  });

  it("shows the agent by its icon, its name only in the tooltip", () => {
    setup();
    const card = row("Upgrade EF Core") as HTMLElement;
    expect(within(card).getByTitle("Claude Code")).toBeTruthy();
    expect(card.textContent).not.toContain("Claude Code");
  });

  it("lists collapsed Archived as a link under the list, which expands it in place", () => {
    setup();
    expect(within(tree()).queryByText("Old work")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Archived 1" }));
    expect(within(tree()).getByText("Old work")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Archived 1" })).toBeNull();
  });
});
