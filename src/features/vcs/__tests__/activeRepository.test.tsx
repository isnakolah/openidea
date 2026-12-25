import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BranchInfo } from "@/bindings";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { deferred } from "@/test/deferred";
import { keepPlace, publishWorkPlaces, type WorkPlace } from "@/workbench/contributions";

const ipc = vi.hoisted(() => ({ branchInfo: vi.fn(), openExternalLog: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    commands: { ...real.commands, vcsBranchInfo: ipc.branchInfo, vcsOpenExternalLog: ipc.openExternalLog },
  };
});

const editor = vi.hoisted(() => ({ path: null as string | null }));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  maybeEditorService: () => ({
    activeInput: () => (editor.path ? { kind: "image", key: editor.path, path: editor.path } : null),
    onActiveInputChange: () => () => {},
  }),
}));

import { activeRepository, useOutsideBranch, usePlaceRepository } from "../activeRepository";
import { useVcs } from "../store";

const project = "/dev/orders";
const kitchen = "/dev/orders/kitchen";
const worktree = "/dev/orders.worktrees/CRT-733";

const orders: WorkPlace = {
  id: "project",
  root: project,
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
};
const late: WorkPlace = {
  id: "task:52",
  root: worktree,
  ref: "CRT-733",
  title: "Refuse orders after closing",
  branch: "fix/CRT-733",
  task: 52,
  isProject: false,
  order: 1,
};

const savedVcs = useVcs.getState();
const savedProject = useProject.getState();

const show = (tab: string) => publishWorkPlaces({ factory: true, tab, places: [orders, late] });
/** What the title bar follows; an action without the widget must come to the same repository. */
const shown = () => {
  const { result } = renderHook(() => usePlaceRepository());
  const { repo, outside } = result.current;
  expect(activeRepository()).toBe(outside ? outside.root : repo);
  return result.current;
};

beforeEach(() => {
  localStorage.clear();
  ipc.branchInfo.mockReset();
  ipc.openExternalLog.mockReset().mockImplementation(async (root: string) => ({ status: "ok", data: root }));
  useProject.setState({ project: { root: project, name: "orders" } as ProjectInfo });
  useVcs.setState({ available: true, root: project, roots: [project, worktree], repo: project });
});

afterEach(() => {
  act(() => {
    keepPlace(null);
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    useVcs.setState(savedVcs);
    useProject.setState(savedProject);
  });
  editor.path = null;
});

describe("a worktree that is a root of the window", () => {
  it("is the repository, whichever one is selected and whichever file is open", () => {
    editor.path = `${project}/src/hours.ts`;
    show("task:52");
    expect(shown()).toEqual({ repo: worktree, roots: [worktree], outside: null });
  });

  it("stays the repository while it is kept and the project's tab is open", () => {
    show("project");
    act(() => keepPlace("task:52"));
    expect(shown()).toEqual({ repo: worktree, roots: [worktree], outside: null });
  });
});

describe("a worktree Git can't work in", () => {
  beforeEach(() => useVcs.setState({ roots: [project, kitchen] }));

  it("is said to be outside, and no action takes the project for it", () => {
    show("task:52");
    expect(shown()).toEqual({ repo: project, roots: [project, kitchen], outside: late });
  });

  it("lists the worktrees of the project's selected repository, not of the open file's", () => {
    editor.path = `${kitchen}/src/oven.ts`;
    show("task:52");
    expect(shown().repo).toBe(project);
  });
});

describe("a worktree of another repository of the factory", () => {
  const home = { id: "home", name: "orders", root: project, home: true };
  const root = "/dev/payments.worktrees/factory-orders-61";
  const payments = { id: "payments", name: "payments", root: "/dev/payments", home: false };
  const refunds: WorkPlace = { ...late, id: "task:61", root, task: 61, repository: payments };
  const showRefunds = () =>
    publishWorkPlaces({ factory: true, tab: "task:61", places: [{ ...orders, repository: home }, refunds] });
  const place = { id: "task:61", root, repo: root, own: false, of: null, refused: null };

  it("is the repository before Git has answered, and after", () => {
    useVcs.setState({ roots: [project] });
    showRefunds();
    expect(shown()).toEqual({ repo: root, roots: [root], outside: null });
    act(() => useVcs.setState({ roots: [root], repo: root, place }));
    expect(shown()).toEqual({ repo: root, roots: [root], outside: null });
  });

  it("is outside once Git refused it, and no action takes the project for it", () => {
    useVcs.setState({ roots: [project], place: { ...place, refused: "not a worktree of this project" } });
    showRefunds();
    expect(shown()).toMatchObject({ repo: root, roots: [root], outside: refunds });
  });
});

describe("the project", () => {
  it("is the repository although a worktree was selected before", () => {
    useVcs.setState({ repo: worktree });
    show("project");
    expect(shown()).toEqual({ repo: project, roots: [project], outside: null });
  });

  it("is the repository although a file of the worktree is open", () => {
    editor.path = `${worktree}/src/hours.ts`;
    show("project");
    expect(shown().repo).toBe(project);
  });

  it("follows the open file among its own repositories", () => {
    useVcs.setState({ roots: [project, kitchen, worktree], repo: worktree });
    editor.path = `${kitchen}/src/oven.ts`;
    show("project");
    expect(shown()).toEqual({ repo: kitchen, roots: [project, kitchen], outside: null });
  });
});

it("follows the open file, else the selected repository, without a factory", () => {
  useVcs.setState({ repo: worktree });
  expect(shown()).toEqual({ repo: worktree, roots: [project, worktree], outside: null });
  editor.path = `${project}/src/hours.ts`;
  expect(shown().repo).toBe(project);
});

describe("the branch of a worktree outside the window's roots", () => {
  const read: BranchInfo = {
    head: "fix/CRT-733-again",
    headCommit: "a1",
    operation: null,
    upstream: null,
    ahead: 2,
    behind: 0,
  };

  it("is the published one until Git has read it there", async () => {
    const answer = deferred<{ status: "ok"; data: BranchInfo }>();
    ipc.branchInfo.mockReturnValue(answer.promise);
    const { result } = renderHook(() => useOutsideBranch(late));
    expect(result.current).toMatchObject({ head: "fix/CRT-733", ahead: 0 });
    await act(async () => answer.resolve({ status: "ok", data: read }));
    await waitFor(() => expect(result.current).toEqual(read));
    expect(ipc.openExternalLog).toHaveBeenCalledWith(worktree);
    expect(ipc.branchInfo).toHaveBeenCalledWith(worktree);
  });

  it("stays the published one when it can't be read", async () => {
    ipc.openExternalLog.mockRejectedValue(new Error("folder is not a Git worktree"));
    const { result } = renderHook(() => useOutsideBranch(late));
    await act(async () => {});
    expect(result.current).toMatchObject({ head: "fix/CRT-733", ahead: 0 });
    expect(ipc.branchInfo).not.toHaveBeenCalled();
  });

  it("is nothing without such a place", () => {
    const { result } = renderHook(() => useOutsideBranch(null));
    expect(result.current).toBeNull();
    expect(ipc.openExternalLog).not.toHaveBeenCalled();
  });
});
