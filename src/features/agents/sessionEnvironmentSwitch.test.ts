import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask, ProjectInfo } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { switchCheckout } from "@/workbench/switchCheckout";
import { followSessions, switchToSession } from "./sessionEnvironmentSwitch";
import { undoWorktreeMove } from "./sessions/workflowActions";
import { openTask, useAgents } from "./store";
import { moveWindowTo } from "./workItemSwitch";

const ipc = vi.hoisted(() => ({
  info: {
    head: "feature/CRT-719-round",
    upstream: "origin/feature/CRT-719-round",
    ahead: 0,
    behind: 2,
    operation: null,
  } as Record<string, unknown>,
  status: [] as unknown[],
  worktrees: [] as unknown[],
  branches: [] as unknown[],
  prBranch: "feature/CRT-719-round",
  remoteOps: [] as unknown[],
}));
const notify = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  call: vi.fn(async (result: Promise<unknown>) => result),
  commands: {
    adoPrGet: vi.fn(async () => ({ pr: { sourceBranch: ipc.prBranch } })),
    vcsBranches: vi.fn(async () => ipc.branches),
    vcsWorktrees: vi.fn(async () => ipc.worktrees),
    vcsBranchInfo: vi.fn(async () => ipc.info),
    vcsStatus: vi.fn(async () => ipc.status),
    vcsRemote: vi.fn(async (_repo: string, _req: unknown, op: unknown) => {
      ipc.remoteOps.push(op);
      return null;
    }),
    agentSetWorkflow: vi.fn(async () => null),
    agentMoveToBranchWorktree: vi.fn(async () => ({
      path: "/r/C.worktrees/CRT-719",
      cwd: "/r/C.worktrees/CRT-719",
      branch: "feature/CRT-719-round",
      base: "origin/feature/CRT-719-round",
      mainBranch: "feature/CRT-636-dishes",
      reused: false,
    })),
  },
}));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction: vi.fn(async () => undefined),
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
  toolWindowService: () => ({ show: vi.fn() }),
}));
vi.mock("@/workbench/switchCheckout", () => ({
  isOpenHere: (p: string) => useProject.getState().project?.root === p,
  // Checkouts share this window, as on a remote project: it moves to them in place.
  checkoutsHaveWindows: () => false,
  switchCheckout: vi.fn(async (p: string) => {
    useProject.setState({ project: { root: p, name: "C" } as unknown as ProjectInfo });
    return "here";
  }),
}));
vi.mock("./workItemSwitch", () => ({
  moveWindowTo: vi.fn(async (_t: unknown, p: string) => {
    useProject.setState({ project: { root: p, name: "C" } as unknown as ProjectInfo });
    return "here";
  }),
}));
vi.mock("./sessions/workflowActions", () => ({ undoWorktreeMove: vi.fn(async () => undefined) }));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  openTask: vi.fn(),
}));

const MAIN = { path: "/r/C", branch: "feature/CRT-636-dishes", main: true };

function task(patch: Partial<AgentTask> = {}): AgentTask {
  return {
    id: "t1",
    title: "[CRT-719] Store the delivery round in its own table",
    status: "ready",
    isolation: "local",
    toolProfile: "workbench",
    cwd: "/r/C",
    branch: "feature/CRT-636-dishes",
    workflow: { ticketKey: "CRT-719", pr: { provider: "azureDevOps", id: "8768", url: "u" } },
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    queue: [],
    ...patch,
  } as AgentTask;
}

const setTask = (t: AgentTask) => useAgents.setState({ tasks: new Map([[t.id, t]]), docked: t.id });
const setPolicy = (sessionSwitch: string) => useProject.setState({ settings: { agents: { sessionSwitch } } as never });
const lastNotice = () =>
  notify.mock.calls.at(-1)?.[0] as { title: string; body?: string; actions: { label: string; run: () => void }[] };

beforeEach(() => {
  useProject.setState({ project: { root: "/r/C", name: "C" } as unknown as ProjectInfo, settings: null as never });
  ipc.worktrees = [MAIN];
  ipc.status = [];
  ipc.remoteOps = [];
  ipc.info = {
    head: "feature/CRT-719-round",
    upstream: "origin/feature/CRT-719-round",
    ahead: 0,
    behind: 2,
    operation: null,
  };
  // The backend's task event: the session now works in its new worktree.
  // `call` is mocked to pass the result through, so this resolves to the data itself.
  vi.mocked(commands.agentMoveToBranchWorktree).mockImplementation((async () => {
    setTask(task({ isolation: "worktree", cwd: "/r/C.worktrees/CRT-719", branch: "feature/CRT-719-round" }));
    return {
      path: "/r/C.worktrees/CRT-719",
      cwd: "/r/C.worktrees/CRT-719",
      branch: "feature/CRT-719-round",
      base: "origin/feature/CRT-719-round",
      mainBranch: "feature/CRT-636-dishes",
      reused: false,
    };
  }) as never);
});

afterEach(() => {
  useAgents.setState({ tasks: new Map(), docked: null });
  vi.clearAllMocks();
});

describe("switching to a session attached to a PR branch", () => {
  it("moves the session into a worktree for the PR's branch, shows it, pulls and offers Undo", async () => {
    setTask(task());
    await switchToSession("t1");
    expect(commands.agentMoveToBranchWorktree).toHaveBeenCalledWith("t1", "feature/CRT-719-round", "CRT-719");
    expect(moveWindowTo).toHaveBeenCalledWith({ id: "t1" }, "/r/C.worktrees/CRT-719", "feature/CRT-719-round", {
      pull: true,
      fetched: true,
      moved: { from: "/r/C", created: true },
    });
    expect(ipc.remoteOps).toEqual([
      { op: "fetch" },
      { op: "pull", rebase: false, expectedBranch: "feature/CRT-719-round" },
    ]);
    const notice = lastNotice();
    expect(notice.title).toBe("Switched to feature/CRT-719-round (worktree) · pulled 2 commits");
    expect(openTask).toHaveBeenCalledWith("t1");

    expect(notice.actions).toEqual([expect.objectContaining({ label: "Undo", undo: true })]);
    notice.actions.find((a) => a.label === "Undo")!.run();
    await vi.waitFor(() => expect(undoWorktreeMove).toHaveBeenCalledWith("t1", null));
  });

  it("doesn't pull over local changes, and offers Pull and Show changes", async () => {
    setTask(task());
    ipc.status = [{ path: "a.cs" }];
    await switchToSession("t1");
    expect(ipc.remoteOps).toEqual([{ op: "fetch" }]);
    const notice = lastNotice();
    expect(notice.title).toBe("Switched to feature/CRT-719-round (worktree)");
    expect(notice.body).toMatch(/not pulled because of local changes/);
    expect(notice.actions.map((a) => a.label)).toEqual(["Pull", "Show changes", "Undo"]);
    notice.actions[0]!.run();
    expect(executeAction).toHaveBeenCalledWith("vcs.pull", "/r/C.worktrees/CRT-719");
  });

  it("waits for the agent's turn to end before moving the session", async () => {
    setTask(task({ status: "running" }));
    const done = switchToSession("t1");
    await vi.waitFor(() => expect(lastNotice()?.title).toMatch(/when the agent's turn ends/));
    expect(commands.agentMoveToBranchWorktree).not.toHaveBeenCalled();
    setTask(task({ status: "ready" }));
    await done;
    expect(commands.agentMoveToBranchWorktree).toHaveBeenCalled();
  });

  it("drops a waiting switch when the user switches to another session", async () => {
    setTask(task({ status: "running" }));
    const first = switchToSession("t1");
    await vi.waitFor(() => expect(commands.adoPrGet).toHaveBeenCalled());
    await Promise.resolve();
    setPolicy("off");
    await switchToSession("t1");
    setTask(task({ status: "ready" }));
    await first;
    expect(commands.agentMoveToBranchWorktree).not.toHaveBeenCalled();
  });
});

describe("the setting", () => {
  it("does nothing to the window when off, but still shows the chat", async () => {
    setPolicy("off");
    setTask(task());
    await switchToSession("t1");
    expect(openTask).toHaveBeenCalledWith("t1");
    expect(commands.vcsWorktrees).not.toHaveBeenCalled();
    expect(moveWindowTo).not.toHaveBeenCalled();
  });

  it("asks first when set to Ask, and switches on yes", async () => {
    setPolicy("ask");
    setTask(task());
    await switchToSession("t1");
    expect(commands.agentMoveToBranchWorktree).not.toHaveBeenCalled();
    const ask = lastNotice();
    expect(ask.title).toBe("Switch the window to feature/CRT-719-round?");
    ask.actions[0]!.run();
    await vi.waitFor(() => expect(commands.agentMoveToBranchWorktree).toHaveBeenCalled());
  });
});

describe("a session whose checkout the window shows", () => {
  it("stays and only pulls; switches to its existing worktree with a plain window move", async () => {
    setTask(task({ isolation: "worktree", cwd: "/r/C", branch: "feature/CRT-719-round" }));
    await switchToSession("t1");
    expect(moveWindowTo).not.toHaveBeenCalled();
    expect(lastNotice().title).toBe("feature/CRT-719-round · pulled 2 commits");

    setTask(task({ isolation: "worktree", cwd: "/r/C.worktrees/CRT-719", branch: "feature/CRT-719-round" }));
    ipc.info = { ...ipc.info, behind: 0 };
    await switchToSession("t1");
    expect(moveWindowTo).toHaveBeenCalledWith({ id: "t1" }, "/r/C.worktrees/CRT-719", "feature/CRT-719-round", {
      pull: true,
    });
    expect(commands.agentMoveToBranchWorktree).not.toHaveBeenCalled();
    const notice = lastNotice();
    expect(notice.title).toBe("Switched to feature/CRT-719-round (worktree)");
    notice.actions.find((a) => a.label === "Undo")!.run();
    await vi.waitFor(() => expect(switchCheckout).toHaveBeenCalledWith("/r/C"));
  });

  it("files a session without a ticket under the one its title names", async () => {
    setPolicy("off");
    setTask(task({ workflow: null }));
    await switchToSession("t1");
    expect(commands.agentSetWorkflow).toHaveBeenCalledWith("t1", { ticketKey: "CRT-719", tag: "task" });
  });
});

describe("following the docked session", () => {
  it("files the docked session under its ticket when it has none", () => {
    const stop = followSessions();
    setTask(task({ workflow: null, title: "Dishes", branch: "feature/CRT-636-dishes" }));
    expect(commands.agentSetWorkflow).toHaveBeenCalledWith("t1", { ticketKey: "CRT-636" });
    stop();
  });
});
