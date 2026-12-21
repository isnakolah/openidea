import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { AgentTask, ExternalSession } from "@/bindings";
import * as actions from "@/platform/actions";
import { registerActions } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { EDITOR_TAB_MIME, type EditorInput } from "@/workbench/contributions";
import { ask, showError } from "@/workbench/messages";
import { ContextMenuHost, dragSession, hideContextMenu } from "@/ui";
import { AgentsHeaderActions, AgentsView } from "./AgentsView";
import { REGISTRY_PAGE, SESSION_KIND } from "./model";
import { usePlatform } from "@/platform/platformInfo";
import { useProject } from "@/platform/project";
import {
  archiveTask,
  unarchiveTask,
  deleteTask,
  dockTask,
  ensureExternalSessions,
  forkExternalSessions,
  importExternalSessions,
  openTask,
  showTaskList,
  useAgents,
} from "./store";
import { useSessionsUi } from "./sessions/sessionsState";
import { useAutomations } from "./automationsModel";
import { taskActions, taskMenu, useAgentsHeaderMenu } from "./taskActions";
import styles from "./Agents.module.css";
import { activateDeepLinks } from "./deepLinks";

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
  loadEntries: vi.fn(async () => {}),
  refreshChanges: vi.fn(async () => {}),
  ensureExternalSessions: vi.fn(async () => {}),
  refreshExternalSessions: vi.fn(async () => {}),
  importExternalSessions: vi.fn(async () => {}),
  forkExternalSessions: vi.fn(async () => {}),
}));

vi.mock("./SessionEditor", () => ({
  SessionEditor: () => <div data-testid="docked-session" />,
}));

vi.mock("@/workbench/messages", () => ({
  ask: vi.fn(async () => ({ button: "ok", checked: false })),
  showError: vi.fn(async () => {}),
}));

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
/** Opens a collapsed group of the tree, e.g. Archived. */
const expand = (group: string) => {
  // The tree opens a group on press of its chevron, as IntelliJ does.
  const toggle = row(group).querySelector<HTMLElement>("[data-tree-toggle]");
  if (toggle) fireEvent.mouseDown(toggle, { button: 0 });
  else fireEvent.click(row(group));
};
const context = (id: string) => {
  fireEvent.mouseDown(row(id), { button: 2 });
  fireEvent.contextMenu(row(id));
};
const tree = () => screen.getByRole("tree", { name: "Agent tasks" });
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
  vi.mocked(ask).mockResolvedValue({ button: "ok", checked: false });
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
    expect(screen.getByRole("menuitem", { name: /^Rename…/ })).toBeTruthy();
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
      expect(screen.getByRole("menuitem", { name: /^Rename…/ })).toBeTruthy();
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
    act(() =>
      editor.listener?.({
        kind: SESSION_KIND,
        key: "one",
        data: { task: "one" },
      }),
    );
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
  it("stops being the focused task list when a docked conversation takes its place", () => {
    setup();
    screen.getByRole("tree", { name: "Agent tasks" }).focus();
    expect(getContext().agentTaskListFocus).toBe(true);
    act(() => useAgents.setState({ docked: "one" }));
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    expect(getContext().agentTaskListFocus).toBe(false);
  });

  it("stops being the focused task list when its focused search field is removed and focus moves on", () => {
    const { container } = render(<button type="button">Elsewhere</button>);
    setup();
    const element = screen.getByLabelText("Search sessions");
    act(() => element.focus());
    expect(getContext().agentTaskListFocus).toBe(true);
    act(() => useAgents.setState({ tasks: new Map() }));
    expect(element).not.toBeInTheDocument();
    act(() => container.querySelector("button")!.focus());
    expect(getContext().agentTaskListFocus).toBe(false);
  });

  it("gives the whole tool window to the conversation when the docked task is the only one", () => {
    useAgents.setState({
      tasks: new Map([task("one")].map((t) => [t.id, t])),
      docked: "one",
    });
    setup();
    expect(screen.queryByRole("tree", { name: "Agent tasks" })).toBeNull();
    expect(screen.getByTestId("docked-session")).toBeTruthy();
  });

  it("offers placement in the Agents options menu, checked by the current one", () => {
    useAgents.setState({ sessionLocation: "toolWindow" });
    const { result } = renderHook(() => useAgentsHeaderMenu());
    expect(result.current).toEqual([
      {
        kind: "action",
        action: "agents.useToolWindow",
        icon: "",
        checked: true,
      },
      { kind: "action", action: "agents.useEditor", icon: "", checked: false },
      { kind: "separator" },
      {
        kind: "action",
        action: "agents.automations",
        label: "Automations…",
        icon: "clock",
      },
      {
        kind: "action",
        action: "agents.openObservability",
        label: "Observability…",
        icon: "toolwindow-profiler",
      },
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
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("two", false, false));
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
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: "Delete Agent Tasks" }));
    expect(vi.mocked(deleteTask).mock.calls).toEqual([
      ["one", false, false],
      ["two", false, false],
      ["three", false, false],
    ]);
  });

  it("right-clicking outside the selection targets only that task", async () => {
    setup();
    select("one");
    select("two", { shiftKey: true });
    context("four");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete…/ }));
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("four", false, false));
  });

  it("archives only eligible tasks in a mixed selection", async () => {
    const tasks = [task("one", "running"), task("two"), task("three", "archived")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    setup();
    expand("Archived");
    select("one");
    select("three", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Archive \(1\)/ }));
    await waitFor(() => expect(archiveTask).toHaveBeenCalledExactlyOnceWith("two"));
  });

  it("leaves Shift+F10 in the search field to the field", () => {
    setup();
    select("one");
    const search = screen.getByRole("textbox", { name: "Search sessions" });
    expect(fireEvent.keyDown(search, { key: "F10", shiftKey: true })).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("unarchives only archived tasks in a mixed selection", async () => {
    const tasks = [task("one"), task("two", "archived"), task("three", "archived")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    setup();
    expand("Archived");
    select("one");
    select("three", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: "Unarchive (2)" }));
    await waitFor(() => expect(unarchiveTask).toHaveBeenCalledTimes(2));
    expect(vi.mocked(unarchiveTask).mock.calls).toEqual([["two"], ["three"]]);
  });

  it("cancels the whole batch", async () => {
    vi.mocked(ask).mockResolvedValue({ button: "cancel", checked: false });
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(deleteTask).not.toHaveBeenCalled();
  });

  it.each([false, true])("applies worktree cleanup (%s) only to worktree tasks", async (checked) => {
    const tasks = [task("one"), task("two", "ready", "worktree")];
    useAgents.setState({ tasks: new Map(tasks.map((t) => [t.id, t])) });
    vi.mocked(ask).mockResolvedValue({ button: "ok", checked });
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(vi.mocked(deleteTask).mock.calls).toEqual([
      ["one", false, false],
      ["two", checked, false],
    ]);
  });

  it("deletes the agent's own session history only when asked", async () => {
    vi.mocked(ask).mockImplementation(async (request) => {
      const shown = render(<>{request.body}</>);
      const option = screen.getByRole("checkbox", {
        name: "Also move the agents' own session histories to the Trash",
      });
      expect(option).not.toBeChecked();
      fireEvent.click(option);
      shown.unmount();
      return { button: "ok", checked: false };
    });
    await taskActions.find((action) => action.id === "agents.deleteTasks")!.run({ ctx: {}, arg: ["one", "two"] });
    expect(vi.mocked(deleteTask).mock.calls).toEqual([
      ["one", false, true],
      ["two", false, true],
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

  it("orders the single-task menu: rename, copy session id, unread; fork; archive, archive below, delete", () => {
    const one = useAgents.getState().tasks.get("one")!;
    const two = useAgents.getState().tasks.get("two")!;
    const menu = taskMenu([{ ...one, capabilities: { fork: true } }], [two]);
    const names = menu.map((item) =>
      item.kind === "separator" ? "-" : "action" in item ? item.action : (item as { id?: string }).id,
    );
    expect(names).toEqual([
      "agents.renameTask",
      "agents.copySessionId",
      "agents.markTasksUnread",
      "-",
      "agents.forkTask",
      "-",
      "agents.archiveTasks",
      "archive-below",
      "agents.deleteTasks",
    ]);
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "terminal.openAt" }));
    expect(menu).not.toContainEqual(expect.objectContaining({ action: "agents.moveToNewWindow" }));
  });

  it("includes Delete… for non-archived tasks in the phone action sheet, matching desktop", () => {
    const ready = useAgents.getState().tasks.get("one")!;
    const running = { ...ready, id: "busy", status: "running" as const };
    const archived = { ...ready, id: "old", status: "archived" as const };
    const phoneActions = [{ id: "changes", label: "Show Changes", run: () => {} }];
    for (const current of [ready, running, archived]) {
      const menu = taskMenu([current], [], { phoneActions });
      expect(menu).toContainEqual(
        expect.objectContaining({ action: "agents.deleteTasks", label: "Delete…", arg: [current.id] }),
      );
    }
  });

  it("marks tasks unread, then offers to mark them read", async () => {
    await taskActions.find((action) => action.id === "agents.markTasksUnread")!.run({ ctx: {}, arg: ["one"] });
    expect(useAgents.getState().unread.has("one")).toBe(true);
    const menu = taskMenu([useAgents.getState().tasks.get("one")!]);
    expect(menu).toContainEqual(
      expect.objectContaining({
        action: "agents.markTasksRead",
        label: "Mark as Read",
      }),
    );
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
      const session = dragSession({
        type: EDITOR_TAB_MIME,
        payload: JSON.stringify({ paneId: "p", tabId: "t" }),
      });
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
      const session = dragSession({
        type: EDITOR_TAB_MIME,
        payload: JSON.stringify({ paneId: "p", tabId: "t" }),
      });
      act(() => session.move(10, 10));
      expect(view.className).not.toContain(styles.dropTarget);
      act(() => session.drop(10, 10));
      expect(dockTask).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});

describe("Agents session list", () => {
  afterEach(() => useProject.setState({ project: null }));

  it("groups sessions as Sessions does, by when they were last worked on, with no Work or Status switch", () => {
    useAgents.setState({
      tasks: new Map(
        [
          { ...task("Pick a stack", "needsInput"), updatedMs: 3 },
          { ...task("Review PR", "running"), updatedMs: 2 },
          { ...task("Old fix"), updatedMs: 1 },
          { ...task("Newer fix"), updatedMs: 5 },
          { ...task("Shelved", "archived"), updatedMs: 9 },
        ].map((t) => [t.id, t]),
      ),
    });
    setup();
    expect(screen.queryByRole("radio", { name: "Work" })).toBeNull();
    const labels = within(tree())
      .getAllByRole("treeitem")
      .map((item) => item.querySelector("[title]")?.getAttribute("title") ?? item.textContent);
    // By when each was last worked on (these are all long ago), newest first; each row keeps its state.
    expect(labels).toEqual([
      expect.stringContaining("Older"),
      "Newer fix",
      "Pick a stack",
      "Review PR",
      "Old fix",
      expect.stringContaining("Archived"),
    ]);
    // Archived starts collapsed and opens in place.
    expand("Archived");
    expect(within(tree()).getByText("Shelved")).toBeTruthy();
  });

  it("names where a session works on its second line, never 'Not linked yet'", () => {
    useAgents.setState({
      tasks: new Map(
        [
          {
            ...task("Harden login", "ready", "worktree"),
            branch: "agent/harden-login",
          },
          task("Notes"),
        ].map((t) => [t.id, t]),
      ),
    });
    setup();
    expect(within(row("Harden login") as HTMLElement).getByText("agent/harden-login")).toBeTruthy();
    expect(within(row("Notes") as HTMLElement).getByText("main checkout")).toBeTruthy();
    expect(screen.queryByText("Not linked yet")).toBeNull();
  });

  it("dots the sessions the session widget counts, but not the one this window is in", () => {
    useAgents.setState({ unread: new Set(["two", "three"]), docked: null });
    setup();
    expect(within(row("two") as HTMLElement).getByRole("img", { name: "Unread" })).toBeTruthy();
    expect(within(row("three") as HTMLElement).getByRole("img", { name: "Unread" })).toBeTruthy();
    expect(within(row("one") as HTMLElement).queryByRole("img", { name: "Unread" })).toBeNull();
  });

  it("filters every group by the search, archived ones included, and highlights the match", () => {
    useAgents.setState({
      tasks: new Map([task("Fix login"), task("Write docs"), task("Fix logout", "archived")].map((t) => [t.id, t])),
    });
    setup();
    fireEvent.change(screen.getByLabelText("Search sessions"), {
      target: { value: "fix" },
    });
    const titles = within(tree())
      .getAllByRole("treeitem")
      .map((item) => item.querySelector("[title]")?.getAttribute("title"))
      .filter(Boolean);
    expect(titles).toEqual(["Fix login", "Fix logout"]);
    expect(tree().querySelectorAll("mark").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Search sessions"), {
      target: { value: "nothing like it" },
    });
    expect(screen.getByText("No matching sessions")).toBeTruthy();
  });

  it("opens a session only on click release, not when starting a drag", () => {
    setup();
    const source = row("two") as HTMLElement;
    const restore = pointAt(source);
    try {
      fireEvent.pointerDown(source, { button: 0, clientX: 10, clientY: 130 });
      fireEvent.mouseDown(source, { button: 0 });
      fireEvent.pointerMove(window, { buttons: 1, clientX: 10, clientY: 60 });
      fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 60 });
      fireEvent.click(source, { button: 0 });
      expect(openTask).not.toHaveBeenCalled();
    } finally {
      restore();
    }
    fireEvent.pointerDown(source, { button: 0, clientX: 10, clientY: 104 });
    fireEvent.mouseDown(source, { button: 0 });
    fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 104 });
    fireEvent.click(source, { button: 0 });
    expect(openTask).toHaveBeenCalledWith("two", { focus: false });
  });

  it("heads a docked conversation with its name and the session menu, leaving metrics to the status line", () => {
    useAgents.setState((s) => {
      const tasks = new Map(s.tasks);
      const t = tasks.get("two")!;
      tasks.set(t.id, { ...t, usage: { used: 85_000, size: 100_000 } });
      return { tasks, docked: "two" };
    });
    const disposeLinks = activateDeepLinks();
    onTestFinished(disposeLinks);
    setup();
    const name = screen.getByRole("button", { name: "Session actions: two" });
    fireEvent.click(name);
    const menu = screen.getByRole("menu", { name: "Session actions" });
    for (const label of ["Rename…", "Session Info", "Copy Session Link", "Fork into New Session", "Stop"])
      expect(within(menu).getByRole("menuitem", { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /History/ })).toBeNull();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Session metrics" })).toBeNull();
    expect(screen.queryByText("85% context")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(showTaskList).toHaveBeenCalled();
  });
});

describe("Agents Not imported group", () => {
  const external = (sessionId: string, over: Partial<ExternalSession> = {}): ExternalSession => ({
    provider: "claude",
    sessionId,
    title: sessionId,
    cwd: null,
    updatedMs: 0,
    createdMs: null,
    inUse: false,
    forkable: true,
    ...over,
  });
  const titles = () =>
    within(tree())
      .getAllByRole("treeitem")
      .map((item) => item.querySelector("[title]")?.getAttribute("title") ?? item.textContent);

  beforeEach(() => {
    useAgents.setState({
      tasks: new Map(
        [
          { ...task("Kept"), updatedMs: 2 },
          { ...task("Gone", "ready", "worktree"), updatedMs: 1 },
          { ...task("Shelved", "archived"), updatedMs: 9 },
        ].map((t) => [t.id, t]),
      ),
      external: [
        external("From terminal", { updatedMs: 5 }),
        external("Codex run", { provider: "codex", updatedMs: 3 }),
      ],
      importing: new Set(),
    });
    useSessionsUi.setState({
      status: new Map([
        [
          "Gone",
          {
            task: "Gone",
            worktree: true,
            worktreeRemoved: true,
            branchExists: true,
            unmerged: 0,
            commits: 0,
            target: "main",
            uncommitted: 0,
          },
        ],
      ]),
    });
  });
  afterEach(() => {
    useAgents.setState({ external: [], importing: new Set() });
    useSessionsUi.setState({ status: new Map() });
  });

  it("lists sessions not imported yet after Worktree removed and before Archived, and loads them on mount", () => {
    setup();
    expect(titles()).toEqual([
      expect.stringContaining("Older"),
      "Kept",
      expect.stringContaining("Worktree removed"),
      "Gone",
      expect.stringContaining("Not imported"),
      "From terminal",
      "Codex run",
      expect.stringContaining("Archived"),
    ]);
    expect(ensureExternalSessions).toHaveBeenCalled();
    // Claude is the usual agent; another one is named on the row.
    expect(within(row("Codex run") as HTMLElement).getByText("codex")).toBeTruthy();
    expect(within(row("From terminal") as HTMLElement).queryByText("claude")).toBeNull();
  });

  it("imports and opens a session on click, but not when the keyboard only selects it", () => {
    setup();
    tree().focus();
    fireEvent.keyDown(tree(), { key: "End" });
    expect(importExternalSessions).not.toHaveBeenCalled();
    select("From terminal");
    expect(importExternalSessions).toHaveBeenCalledExactlyOnceWith([
      {
        provider: "claude",
        sessionId: "From terminal",
        title: "From terminal",
      },
    ]);
    expect(openTask).not.toHaveBeenCalled();
    expect(actions.executeAction).not.toHaveBeenCalledWith("agents.openTask", expect.anything());
  });

  it("forks a session another app has open when activated with Enter", () => {
    useAgents.setState({
      external: [external("Shared", { inUse: true, cwd: "/elsewhere" })],
    });
    setup();
    select("Shared");
    vi.mocked(forkExternalSessions).mockClear();
    fireEvent.keyDown(row("Shared"), { key: "Enter" });
    expect(forkExternalSessions).toHaveBeenCalledWith([
      {
        provider: "claude",
        sessionId: "Shared",
        cwd: "/elsewhere",
        title: "Shared",
      },
    ]);
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("shows a session being imported as busy and doesn't import it again", () => {
    useAgents.setState({ importing: new Set(["claude:From terminal"]) });
    setup();
    expect(within(row("From terminal") as HTMLElement).getByText("Importing…")).toBeTruthy();
    select("From terminal");
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("filters the group by the search and hides it when nothing matches", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Search sessions"), {
      target: { value: "codex" },
    });
    expect(titles()).toEqual([expect.stringContaining("Not imported"), "Codex run"]);
    fireEvent.change(screen.getByLabelText("Search sessions"), {
      target: { value: "kept" },
    });
    expect(titles()).toEqual([expect.stringContaining("Older"), "Kept"]);
  });

  it("offers only importing in the row's context menu", () => {
    setup();
    context("From terminal");
    expect(screen.getByRole("menuitem", { name: /^Import and Open/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /^Import Sessions…/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /^Delete/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /^Archive/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Import and Open/ }));
    expect(importExternalSessions).toHaveBeenCalledTimes(1);
  });
});

// The phone lists status groups only, so upstream's pinned and custom sections are not asserted.
it("hides filtered automated runs on the phone, and finds them by search", async () => {
  const { AgentsPhone } = await import("./AgentsPhone");
  const run = (n: number): AgentTask => ({
    ...task("auto-" + n),
    automation: {
      automationName: "Daily",
      automationId: "daily",
      runId: "run" + n,
      runNumber: n,
      triggerSummary: "Daily",
    },
  });
  const records = [task("one"), task("two"), task("three"), task("four"), task("five"), run(1), run(2)];
  useAgents.setState({
    tasks: new Map(records.map((t) => [t.id, t])),
    unread: new Set(),
  });
  useAutomations.setState({ automatedRunFilter: "attention" });
  render(<AgentsPhone />);
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows).toHaveLength(6);
  for (const title of ["one", "two", "three", "four", "five", "auto-2"])
    expect(rows).toContainEqual(expect.stringContaining(title));
  fireEvent.change(screen.getByLabelText("Search tasks"), {
    target: { value: "auto-1" },
  });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByRole("listitem")).toHaveTextContent("auto-1");
});
