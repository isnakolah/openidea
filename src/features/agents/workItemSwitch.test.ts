import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";
import { registerActions } from "@/platform/actions";
import { useCheckoutSwitch } from "@/platform/checkoutSwitch";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { ask } from "@/workbench/messages";
import { useTasks } from "@/workbench/tasks";
import { openTask, useAgents } from "./store";
import { switchBack, switchToWorkItem } from "./workItemSwitch";
import { useWorkItemUi, workItemsNow } from "./workItemState";

const ipc = vi.hoisted(() => ({ head: "main" as string | null, status: [] as unknown[] }));
const notify = vi.hoisted(() => vi.fn());

vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  call: vi.fn(async (result: Promise<unknown>) => result),
  commands: {
    vcsBranchInfo: vi.fn(async () => ({ head: ipc.head })),
    vcsStatus: vi.fn(async () => ipc.status),
    agentPrepareSwitch: vi.fn(async () => null),
    projectPrepareCheckoutSwitch: vi.fn(async () => null),
    windowReleaseCheckout: vi.fn(async () => false),
  },
}));
vi.mock("@/workbench/messages", () => ({ ask: vi.fn(async () => ({ button: "cancel", checked: false })) }));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openTask: vi.fn(),
}));

function task(id: string, patch: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: id,
    status: "ready",
    isolation: "local",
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
    ...patch,
  };
}

const opened = vi.fn();
const checkedOut = vi.fn();
const shelved = vi.fn();
let dispose: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  ipc.head = "main";
  ipc.status = [];
  useProject.setState({ project: { root: "/project" } as never });
  useWorkItemUi.setState({ previous: null });
  useAgents.setState({
    loaded: true,
    docked: "here",
    organize: { groups: [], groupOf: {}, pinned: [] },
    entries: new Map(),
    tasks: new Map(
      [
        task("here", { branch: "agent/1-here", isolation: "worktree", cwd: "/project" }),
        task("there", { branch: "agent/8423-recompile", isolation: "worktree", cwd: "/project.worktrees/8423" }),
        task("checkout", { branch: "restructure/monorepo" }),
        task("loose"),
      ].map((t) => [t.id, t]),
    ),
  });
  dispose = registerActions([
    {
      id: "file.openProjectPath",
      title: "Open Project Path",
      run: ({ arg }) => {
        opened(arg);
        const { path, newWindow } = arg as { path: string; newWindow: boolean };
        // The running agents are handed over before this window opens another folder.
        if (!newWindow) expect(commands.projectPrepareCheckoutSwitch).toHaveBeenCalled();
        if (!newWindow) useProject.setState({ project: { root: path } as never });
      },
    },
    {
      id: "vcs.log.checkoutBranch",
      title: "Checkout Branch",
      run: ({ arg }) => {
        checkedOut(arg);
        ipc.head = (arg as { branch: { name: string } }).branch.name;
      },
    },
    { id: "vcs.shelveSilently", title: "Shelve Silently", run: () => void shelved() },
  ]);
});
afterEach(() => {
  dispose();
  useProject.setState({ project: null });
});

const item = (taskId: string) => workItemsNow().find((i) => i.tasks.some((t) => t.id === taskId))!;

describe("switchToWorkItem", () => {
  it("opens another worktree's item in this window, then its session, and offers Back", async () => {
    await switchToWorkItem(item("there"));
    expect(opened).toHaveBeenCalledWith({ path: "/project.worktrees/8423", newWindow: false });
    expect(openTask).toHaveBeenCalledWith("there");
    expect(useWorkItemUi.getState().previous).toEqual({ id: "ref:#1", key: "#1", task: "here" });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Switched to #8423 · agent/8423-recompile", actions: [expect.any(Object)] }),
    );
    expect(notify.mock.calls[0]![0].actions[0].label).toBe("Back to #1");
  });

  it("only shows the chat with Alt, and opens a new window with Cmd", async () => {
    await switchToWorkItem(item("there"), "chat");
    expect(opened).not.toHaveBeenCalled();
    // Open Chat Only keeps the session in this window, away from its checkout.
    expect(openTask).toHaveBeenCalledWith("there", { here: true });
    await switchToWorkItem(item("there"), "window");
    expect(opened).toHaveBeenCalledWith({ path: "/project.worktrees/8423", newWindow: true });
    expect(useProject.getState().project?.root).toBe("/project");
  });

  it("stays put when opening the worktree was cancelled, the chat back where it was", async () => {
    dispose();
    dispose = registerActions([{ id: "file.openProjectPath", title: "Open Project Path", run: () => {} }]);
    await switchToWorkItem(item("there"));
    expect(vi.mocked(openTask).mock.calls).toEqual([
      ["there", { focus: false }],
      ["here", { focus: false }],
    ]);
    expect(notify).not.toHaveBeenCalled();
    expect(useCheckoutSwitch.getState().target).toBeNull();
  });

  it("switches in place: the chat moves at once, the editor dims and the status bar shows progress", async () => {
    const during: Array<{ target: string | null; progress: string[]; chat: boolean }> = [];
    dispose();
    dispose = registerActions([
      {
        id: "file.openProjectPath",
        title: "Open Project Path",
        run: ({ arg }) => {
          during.push({
            target: useCheckoutSwitch.getState().target,
            progress: useTasks
              .getState()
              .tasks.filter((t) => !t.done)
              .map((t) => t.title),
            chat: vi.mocked(openTask).mock.calls.some(([id]) => id === "there"),
          });
          useProject.setState({ project: { root: (arg as { path: string }).path } as never });
        },
      },
    ]);
    await switchToWorkItem(item("there"));
    expect(during).toEqual([
      { target: "agent/8423-recompile", progress: ["Switching to agent/8423-recompile…"], chat: true },
    ]);
    expect(useCheckoutSwitch.getState().target).toBeNull();
    expect(useTasks.getState().tasks.find((t) => t.id === "workbench.checkoutSwitch")?.done).toBe(true);
  });

  it("just shows the chat of an item in this folder without a branch", async () => {
    await switchToWorkItem(item("loose"));
    expect(opened).not.toHaveBeenCalled();
    expect(openTask).toHaveBeenCalledWith("loose");
    expect(notify).not.toHaveBeenCalled();
  });

  it("checks out a checkout item's branch when nothing is uncommitted", async () => {
    await switchToWorkItem(item("checkout"));
    expect(ask).not.toHaveBeenCalled();
    expect(checkedOut).toHaveBeenCalledWith({ branch: { name: "restructure/monorepo", remote: false } });
    expect(openTask).toHaveBeenCalledWith("checkout");
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Switched to restructure/monorepo · restructure/monorepo" }),
    );
  });

  it("asks before moving uncommitted changes, and shelves them on Shelve and Switch", async () => {
    ipc.status = [{}, {}, {}];
    await switchToWorkItem(item("checkout"));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: "Switch to restructure/monorepo?" }));
    expect(checkedOut).not.toHaveBeenCalled();
    expect(openTask).not.toHaveBeenCalled();

    vi.mocked(ask).mockResolvedValueOnce({ button: "shelve", checked: false });
    await switchToWorkItem(item("checkout"));
    expect(shelved).toHaveBeenCalled();
    expect(checkedOut).toHaveBeenCalled();
    expect(openTask).toHaveBeenCalledWith("checkout");
  });

  it("goes back to the previous item", async () => {
    await switchToWorkItem(item("there"));
    vi.mocked(openTask).mockClear();
    useAgents.setState({ docked: "there" });
    await switchBack();
    expect(opened).toHaveBeenLastCalledWith({ path: "/project", newWindow: false });
    expect(openTask).toHaveBeenCalledWith("here");
  });
});
