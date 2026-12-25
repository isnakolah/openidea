import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { AgentTask } from "@/bindings";
import * as actions from "@/platform/actions";
import { registerActions } from "@/platform/actions";
import { registerAgentSource, type AgentSource } from "@/workbench/contributions";
import { ask, showError } from "@/workbench/messages";
import { REGISTRY_PAGE, SWARM_PAGE } from "./model";
import { deleteTask, useAgents } from "./store";
import { useAutomations } from "./automationsModel";
import { taskActions, taskMenu, useAgentsHeaderMenu } from "./taskActions";
import { loadTaskListOptions, setTaskListOptions, useTaskListOptions } from "./taskListOptions";
import { useFormFactor } from "@/platform/formFactor";

vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openTask: vi.fn(),
  archiveTask: vi.fn(async () => {}),
  unarchiveTask: vi.fn(async () => {}),
  deleteTask: vi.fn(async () => {}),
  loadEntries: vi.fn(async () => {}),
  refreshChanges: vi.fn(async () => {}),
  ensureExternalSessions: vi.fn(async () => {}),
  refreshExternalSessions: vi.fn(async () => {}),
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

let dispose: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(actions, "executeAction");
  vi.mocked(ask).mockResolvedValue({ button: "ok", checked: false });
  useAgents.setState({
    loaded: true,
    error: null,
    tasks: new Map([task("one"), task("two"), task("three"), task("four")].map((t) => [t.id, t])),
    organize: { groups: [], groupOf: {}, pinned: [] },
    organizeRoot: null,
    docked: null,
    homeOpen: false,
    entries: new Map(),
    changes: new Map(),
    unread: new Set(),
  });
  dispose = registerActions(taskActions);
});
afterEach(() => {
  dispose();
  vi.restoreAllMocks();
});

describe("the Agents window's menu", () => {
  it("has what looks after the sessions, after what each source of rows adds", () => {
    const own = { kind: "action", action: "factory.settings", icon: "settings" } as const;
    onTestFinished(
      registerAgentSource({ id: "factory", more: () => [own], subscribe: () => () => {} } as unknown as AgentSource),
    );
    const { result } = renderHook(() => useAgentsHeaderMenu());
    expect(result.current).toEqual([
      own,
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
      { kind: "separator" },
      { kind: "action", action: "file.settings", arg: SWARM_PAGE, label: "Swarm Settings", icon: "swarm" },
      { kind: "action", action: "file.settings", arg: REGISTRY_PAGE, label: "Agent Settings", icon: "settings" },
    ]);
  });

  it("offers the usage of the session shown", () => {
    useAgents.setState({ docked: "one" });
    const { result } = renderHook(() => useAgentsHeaderMenu());
    expect(result.current).toContainEqual(expect.objectContaining({ action: "agents.showUsage", arg: "one" }));
  });

  it("sorts the phone's task list by creation or last update, and keeps the choice", () => {
    const previous = useFormFactor.getState();
    onTestFinished(() => {
      useFormFactor.setState(previous);
      useTaskListOptions.setState({ sortBy: "created" });
      localStorage.clear();
    });
    useFormFactor.setState({ formFactor: "phone", touch: true });
    const { result, rerender } = renderHook(() => useAgentsHeaderMenu());
    const sortSubmenu = () =>
      (
        result.current.find((item) => "id" in item && item.id === "sort-tasks") as {
          submenu: { action?: string; checked?: boolean }[];
        }
      ).submenu.map((item) => [item.action, item.checked]);
    expect(sortSubmenu()).toEqual([
      ["agents.sortByCreated", true],
      ["agents.sortByUpdated", false],
    ]);
    act(() => setTaskListOptions({ sortBy: "updated" }));
    rerender();
    expect(sortSubmenu()).toEqual([
      ["agents.sortByCreated", false],
      ["agents.sortByUpdated", true],
    ]);
    expect(loadTaskListOptions()).toEqual({ sortBy: "updated" });
    localStorage.setItem("openidea.agents.taskList.v1", JSON.stringify({ sortBy: "bogus" }));
    expect(loadTaskListOptions()).toEqual({ sortBy: "created" });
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
});

describe("Agents bulk actions", () => {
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

  it("orders the single-task menu: rename, copy session id, unread; fork, show changes, export; archive, archive below, delete", () => {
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
      "changes:open",
      "agents.exportMarkdown",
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
