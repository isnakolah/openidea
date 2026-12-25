/** Git works in the place the title bar shows: every action takes its repository from here. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BranchInfo, FileStatus, ProjectInfo, VcsRoot } from "@/bindings";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { keepPlace, publishWorkPlaces, type WorkPlace } from "@/workbench/contributions";
import { operationRepo } from "../actions";
import { activeRepository, installPlaceRepository } from "../activeRepository";
import { installCommitMessages, useCommit } from "../commitStore";
import { goToRefRepositories } from "../logStore";
import { allRepos, gitRepos } from "../ops";
import {
  currentRepo,
  currentRepoRoot,
  installVcsStore,
  knownRoots,
  refreshNow,
  repoOf,
  selectRepo,
  useVcs,
  workingRoot,
} from "../store";

const project = "/dev/orders";
const kitchen = "/dev/orders/kitchen";
const worktree = "/dev/orders.worktrees/CRT-733";

const place = (over: Partial<WorkPlace>): WorkPlace => ({
  id: "project",
  root: project,
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
  ...over,
});
const orders = place({});
const late = place({
  id: "task:52",
  root: worktree,
  ref: "CRT-733",
  title: "Refuse orders after closing",
  branch: "fix/CRT-733",
  task: 52,
  isProject: false,
  order: 1,
});
const show = (tab: string) => publishWorkPlaces({ factory: true, tab, places: [orders, late] });

const root = (at: string, over: Partial<VcsRoot> = {}): VcsRoot => ({
  root: at,
  branchRoot: at,
  kind: "git",
  operation: null,
  head: at === worktree ? "fix/CRT-733" : "main",
  headCommit: "a1b2c3d",
  ...over,
});
const shownRoot = root(worktree, { branchRoot: project, place: true });
const edited = (path: string): FileStatus => ({
  path,
  relPath: path.split("/").at(-1)!,
  staged: null,
  unstaged: "modified",
  renamedFrom: null,
});
const inProject = edited(`${project}/hours.ts`);
const inWorktree = edited(`${worktree}/hours.ts`);
const info = (head: string): BranchInfo => ({
  head,
  headCommit: "a1b2c3d",
  upstream: null,
  ahead: 0,
  behind: 0,
  operation: null,
});

type Ok<T> = { status: "ok"; data: T };
const ok = <T>(data: T): Ok<T> => ({ status: "ok", data });
const showPlace = vi.fn();
let roots: VcsRoot[];
let hostPlace: string | null;
let stop: Array<() => void> = [];

beforeEach(() => {
  localStorage.clear();
  hostPlace = null;
  roots = [root(project), root(kitchen)];
  showPlace.mockReset().mockImplementation(async (at: string | null) => {
    hostPlace = at;
    return ok(at);
  });
  vi.spyOn(commands, "vcsShowPlace").mockImplementation(showPlace);
  vi.spyOn(commands, "vcsRoots").mockImplementation(async () => ok(hostPlace ? [...roots, shownRoot] : roots));
  vi.spyOn(commands, "vcsStatus").mockImplementation(async () => ok([inProject]));
  vi.spyOn(commands, "vcsStatusPaths").mockImplementation(async (paths) =>
    ok(hostPlace && paths.includes(worktree) ? [inWorktree] : []),
  );
  vi.spyOn(commands, "vcsBranchInfo").mockImplementation(async (repo) =>
    ok(info(repo === worktree ? "fix/CRT-733" : "main")),
  );
  useProject.setState({
    project: { root: project, name: "orders", isGit: true, trusted: true, settings: {} } as ProjectInfo,
  });
  stop = [installVcsStore(), installPlaceRepository()];
});

afterEach(() => {
  // The store forgets a project only while it follows it.
  useProject.setState({ project: null });
  stop.reverse().forEach((off) => off());
  keepPlace(null);
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
  vi.restoreAllMocks();
});

describe("which repository a place is a worktree of, before Git has answered", () => {
  const home = { id: "home", name: "orders", root: project, home: true };
  const refunds = place({
    id: "task:61",
    root: "/dev/payments.worktrees/factory-orders-61",
    task: 61,
    isProject: false,
    repository: { id: "payments", name: "payments", root: "/dev/payments", home: false },
  });
  const own = { ...late, repository: home };
  const places = [{ ...orders, repository: home }, own, refunds];

  beforeEach(async () => {
    roots = [root(project)];
    await refreshNow();
  });

  it("is the project for a task of home", () => {
    publishWorkPlaces({ factory: true, tab: "task:52", places });
    expect(useVcs.getState().place).toMatchObject({ repo: worktree, of: project });
    expect(workingRoot(project)).toBe(worktree);
  });

  it("is never the project for a task in another repository", () => {
    publishWorkPlaces({ factory: true, tab: "task:61", places });
    expect(useVcs.getState().place).toMatchObject({ repo: refunds.root, own: false, of: null });
    expect(workingRoot(project)).toBe(project);
  });
});

describe("a worktree that is shown", () => {
  beforeEach(async () => {
    await refreshNow();
    show("task:52");
    await refreshNow();
  });

  it("is what Pull, Merge, Rebase, Reset, Stash, Tag and New Branch start on", () => {
    expect(currentRepo()).toBe(worktree);
    expect(currentRepoRoot()).toBe(worktree);
    expect(operationRepo(undefined)).toBe(worktree);
    expect(activeRepository()).toBe(worktree);
  });

  it("is all that Update, Push, Fetch, the Log and Stashes go through", () => {
    expect(allRepos()).toEqual([worktree]);
    expect(gitRepos()).toEqual([worktree]);
    expect(goToRefRepositories()).toEqual([worktree]);
    expect(useVcs.getState().roots).toEqual([worktree]);
  });

  it("is where the Commit window has its files and its branch from", () => {
    const { status, branch, statusLoaded } = useVcs.getState();
    expect(status).toEqual([inWorktree]);
    expect(branch?.head).toBe("fix/CRT-733");
    expect(statusLoaded).toBe(true);
  });

  it("leaves the files of the project to the project", () => {
    expect(repoOf(inProject.path)).toBe(project);
    expect(operationRepo([inProject.path])).toBe(project);
    expect(useVcs.getState().byPath.get(inProject.path)).toEqual(inProject);
    expect(knownRoots()).toEqual([worktree, project, kitchen]);
  });

  it("is not left by selecting another repository", async () => {
    await selectRepo(kitchen);
    expect(currentRepo()).toBe(worktree);
  });

  it("gives the project back, with the repository and the files it had", async () => {
    show("project");
    expect(useVcs.getState()).toMatchObject({ place: null, repo: project, roots: [project, kitchen] });
    expect(useVcs.getState().status).toEqual([inProject]);
    await refreshNow();
    expect(showPlace).toHaveBeenLastCalledWith(null);
    expect(useVcs.getState()).toMatchObject({ repo: project, roots: [project, kitchen], status: [inProject] });
  });
});

it("goes back to the repository that was selected in the project", async () => {
  await refreshNow();
  await selectRepo(kitchen);
  show("task:52");
  await refreshNow();
  show("project");
  expect(currentRepo()).toBe(kitchen);
});

it("has the project's branch at once when the window began in a worktree", async () => {
  show("task:52");
  await refreshNow();
  show("project");
  expect(useVcs.getState().branch?.head).toBe("main");
});

it("stays in the worktree that is kept, whichever tab is open", async () => {
  await refreshNow();
  show("task:52");
  keepPlace("task:52");
  show("project");
  await refreshNow();
  expect(currentRepo()).toBe(worktree);
  keepPlace(null);
  expect(currentRepo()).toBe(project);
});

it("never works in the project when Git can't work in the worktree", async () => {
  await refreshNow();
  showPlace.mockResolvedValue({
    status: "error",
    error: { kind: "notFound", message: `The folder ${worktree} does not exist` },
  });
  show("task:52");
  await refreshNow();
  const { repo, roots: shown, status, place: at } = useVcs.getState();
  expect({ repo, shown, status }).toEqual({ repo: worktree, shown: [], status: [] });
  expect(at?.refused).toBe(`The folder ${worktree} does not exist`);
  expect(activeRepository()).toBe(worktree);
});

it("works in the worktree as soon as its folder is there again", async () => {
  await refreshNow();
  showPlace.mockResolvedValue({ status: "error", error: { kind: "notFound", message: "It does not exist" } });
  show("task:52");
  await refreshNow();
  showPlace.mockImplementation(async (at: string | null) => {
    hostPlace = at;
    return ok(at);
  });
  await refreshNow();
  expect(useVcs.getState().place?.refused).toBeNull();
  expect(useVcs.getState()).toMatchObject({ roots: [worktree], status: [inWorktree] });
});

it("shows the last of two places that are chosen one after the other", async () => {
  await refreshNow();
  show("task:52");
  show("project");
  await refreshNow();
  await refreshNow();
  expect(hostPlace).toBeNull();
  expect(useVcs.getState()).toMatchObject({ place: null, repo: project, status: [inProject] });
});

it("leaves out a worktree that only another window shows", async () => {
  hostPlace = worktree;
  await refreshNow();
  expect(useVcs.getState().roots).toEqual([project, kitchen]);
});

it("tells the host nothing without a factory", async () => {
  await refreshNow();
  await selectRepo(kitchen);
  expect(showPlace).not.toHaveBeenCalled();
  expect(useVcs.getState()).toMatchObject({ place: null, repo: kitchen, roots: [project, kitchen] });
  expect(commands.vcsStatusPaths).not.toHaveBeenCalled();
});

it("keeps a commit message for each place", async () => {
  stop.push(installCommitMessages());
  await refreshNow();
  useCommit.setState({ message: "Open the kitchen earlier" });
  show("task:52");
  expect(useCommit.getState().message).toBe("");
  useCommit.setState({ message: "Refuse late orders" });
  show("project");
  expect(useCommit.getState().message).toBe("Open the kitchen earlier");
  show("task:52");
  expect(useCommit.getState().message).toBe("Refuse late orders");
});
