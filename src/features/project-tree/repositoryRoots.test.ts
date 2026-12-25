import { createElement } from "react";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProjectInfo } from "@/platform/ipc";
import { useActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import {
  provideEditorService,
  publishWorkPlaces,
  registerProjectViewRoot,
  setShownRepositories,
  type EditorService,
  type WorkPlace,
} from "@/workbench/contributions";
import { publishRepositoryFolders, type RepositoryFolder } from "@/workbench/contributions/repositoryFolders";
import { MemoryFs, setProjectFsForTests } from "./fs";
import { useProjectHeaderMenu } from "./HeaderActions";
import { ProjectView } from "./ProjectView";
import { RepositoryRootsHost } from "./RepositoryRootsHost";
import { repositoryRootsOf } from "./repositoryRoots";
import {
  canRevealInProjectTree,
  currentModel,
  initProjectTree,
  isReadOnlyPath,
  loadDir,
  ownRoot,
  revealPath,
  setExpanded,
  useProjectTree,
} from "./store";

const HOME = "/dev/orders";
const PAYMENTS = "/dev/payments";
const TREE = "/dev/payments.worktrees/CRT-840";
const FILE = `${TREE}/src/Receipt.cs`;

const place = (over: Partial<WorkPlace>): WorkPlace => ({
  id: "project",
  root: HOME,
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
  repository: { id: "home", name: "orders", root: HOME, home: true },
  ...over,
});
const home = place({});
const elsewhere = place({
  id: "task:58",
  root: TREE,
  ref: "CRT-840",
  title: "Receipts in the currency of the card",
  branch: "CRT-840",
  task: 58,
  isProject: false,
  order: 1,
  repository: { id: "payments", name: "payments", root: PAYMENTS, home: false },
});
const atHome = place({ id: "task:52", root: `${HOME}.worktrees/CRT-733`, ref: "CRT-733", task: 52, isProject: false });

const folder = (name: string, branch: string | null = "main"): RepositoryFolder => ({
  id: name,
  name,
  root: `/dev/${name}`,
  branch,
});
const others = [folder("payments"), folder("notify", null)];

describe("which repositories are shown", () => {
  const own = [HOME];
  const names = (...args: Parameters<typeof repositoryRootsOf>) => repositoryRootsOf(...args).map((r) => r.path);

  it("is home alone at home, and for a task of home", () => {
    expect(names(null, [], "here", own)).toEqual([]);
    expect(names(home, others, "here", own)).toEqual([]);
    expect(names(atHome, others, "here", own)).toEqual([]);
  });

  it("is the repository of the task elsewhere", () => {
    expect(repositoryRootsOf(elsewhere, others, "here", own)).toEqual([
      { id: "payments", name: "payments", path: TREE, note: "CRT-840", here: true, of: "task" },
    ]);
  });

  it("is every one, each once", () => {
    expect(names(home, others, "all", own)).toEqual([PAYMENTS, "/dev/notify"]);
    expect(names(elsewhere, others, "all", own)).toEqual([TREE, "/dev/notify"]);
  });

  it("knows a main checkout and a pull request's folder", () => {
    const [main] = repositoryRootsOf({ ...elsewhere, root: PAYMENTS }, [], "here", own);
    expect(main!.of).toBeNull();
    const [review] = repositoryRootsOf({ ...elsewhere, id: "pr:8790", ref: "PR 8790" }, [], "here", own);
    expect(review!.of).toBe("review");
  });

  it("leaves out one inside the project, or around it", () => {
    expect(names(null, [{ ...folder("lib"), root: `${HOME}/lib` }], "all", own)).toEqual([]);
    expect(names(null, [{ ...folder("dev"), root: "/dev" }], "all", own)).toEqual([]);
    // Only the name begins the same.
    expect(names(null, [folder("orders-api")], "all", own)).toEqual(["/dev/orders-api"]);
  });
});

describe("the tree", () => {
  let fs: MemoryFs;
  const at = (tab: WorkPlace, folders = others) =>
    act(() => {
      publishRepositoryFolders(folders);
      publishWorkPlaces({ factory: true, tab: tab.id, places: tab === home ? [home] : [home, tab] });
    });
  const labels = () => currentModel().roots.map((r) => r.label);
  const rootAt = (path: string) => currentModel().roots.find((r) => r.path === path);
  const isOpen = (path: string) => useProjectTree.getState().expanded.has(currentModel().keyOfPath.get(path)!);

  beforeEach(() => {
    localStorage.clear();
    fs = new MemoryFs(
      {
        [`${HOME}/README.md`]: "x",
        [FILE]: "x",
        [`${TREE}/README.md`]: "x",
        [`${PAYMENTS}/README.md`]: "x",
        "/dev/notify/README.md": "x",
      },
      HOME,
    );
    setProjectFsForTests(fs, HOME);
    provideEditorService({ openFile: async () => {}, activePath: () => null } as unknown as EditorService);
    useProject.setState({ project: { root: HOME, name: "orders" } as ProjectInfo });
    initProjectTree(HOME, "orders");
    act(() => setShownRepositories("here"));
    render(createElement(RepositoryRootsHost));
  });
  afterEach(() => {
    cleanup();
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    publishRepositoryFolders([]);
    setProjectFsForTests(null);
    initProjectTree(null);
    useProject.setState({ project: null });
  });

  it("is as before with home alone", () => {
    const before = currentModel().roots;
    at(home, []);
    expect(currentModel().roots).toEqual(before);
    expect(useActions.getState().actions.has("project.repositories.all")).toBe(false);
    const { result } = renderHook(() => useProjectHeaderMenu());
    expect(result.current.map((i) => ("label" in i ? i.label : null))).toEqual(["Behavior", "Appearance", "Sort By"]);
  });

  it("puts the task's repository above home, open, and home stays the project's root", () => {
    at(elsewhere);
    expect(labels()).toEqual(["payments", "orders"]);
    expect(rootAt(TREE)).toMatchObject({ detail: "CRT-840", icon: "repository" });
    expect(isOpen(TREE)).toBe(true);
    expect(ownRoot(currentModel())!.path).toBe(HOME);
    expect(isReadOnlyPath(FILE)).toBe(false);
  });

  it("shows every repository, main checkouts read-only", () => {
    at(elsewhere);
    act(() => setShownRepositories("all"));
    expect(labels()).toEqual(["payments", "orders", "notify"]);
    expect(isReadOnlyPath("/dev/notify/README.md")).toBe(true);
    expect(isReadOnlyPath(`${HOME}/README.md`)).toBe(false);
    at(home);
    expect(labels()).toEqual(["orders", "payments", "notify"]);
    expect(rootAt(PAYMENTS)).toMatchObject({ detail: "main", readOnly: true });
  });

  it("offers the choice in the menu and as actions", () => {
    at(home);
    const { result } = renderHook(() => useProjectHeaderMenu());
    const choice = () => result.current.slice(0, 2).map((i) => "checked" in i && i.checked);
    expect(choice()).toEqual([true, false]);
    act(() => (result.current[1] as { run: () => void }).run());
    expect(choice()).toEqual([false, true]);
    expect(labels()).toEqual(["orders", "payments", "notify"]);
    expect(useActions.getState().actions.get("project.repositories.all")!.toggled!()).toBe(true);
  });

  it("takes the root away with the task, and brings it back as it was", async () => {
    at(elsewhere);
    await act(() => loadDir(TREE));
    await act(() => loadDir(`${TREE}/src`));
    const src = currentModel().keyOfPath.get(`${TREE}/src`)!;
    act(() => setExpanded(new Set([...useProjectTree.getState().expanded, src])));
    at(home);
    expect(labels()).toEqual(["orders"]);
    // Nobody told the tree of this one meanwhile.
    fs.nodes.set(`${TREE}/src/Refund.cs`, { kind: "file", size: 1 });
    at(elsewhere);
    expect(isOpen(`${TREE}/src`)).toBe(true);
    await expect.poll(() => currentModel().keyOfPath.has(`${TREE}/src/Refund.cs`)).toBe(true);
  });

  it("does not open again one that was closed", () => {
    at(elsewhere);
    act(() => setExpanded(new Set([HOME])));
    at(home);
    at(elsewhere);
    expect(isOpen(TREE)).toBe(false);
  });

  it("keeps a root that is gone, as unavailable, until the place is left", async () => {
    const gone = { ...elsewhere, root: "/dev/payments.worktrees/gone" };
    at(gone);
    await act(() => loadDir(gone.root));
    expect(labels()).toEqual(["payments", "orders"]);
    expect(useProjectTree.getState().unavailableRoots.has(gone.root)).toBe(true);
    at(home);
    expect(useProjectTree.getState().unavailableRoots.size).toBe(0);
  });

  it("selects a file of a task elsewhere", () => {
    expect(canRevealInProjectTree(FILE)).toBe(false);
    at(elsewhere);
    act(() => void expect(revealPath(FILE)).toBe(true));
    expect(isOpen(TREE)).toBe(true);
    expect(useProjectTree.getState().revealRequest?.path).toBe(FILE);
  });

  it("is in the Solution pane of a .NET project too", () => {
    const off = registerProjectViewRoot({
      id: "solution",
      label: "Orders",
      icon: "folder",
      view: "solution",
      children: [{ id: "api", label: "Orders.Api", icon: "folder", path: `${HOME}/src` }],
    });
    try {
      act(() => useProjectTree.setState({ mode: "solution", dotnet: true }));
      at(elsewhere);
      expect(labels()).toEqual(["payments", "Orders"]);
      expect(canRevealInProjectTree(FILE)).toBe(true);
    } finally {
      off();
      act(() => useProjectTree.setState({ mode: "project", dotnet: null }));
    }
  });

  it("marks the rows of repositories, and only then home's", async () => {
    render(createElement(ProjectView));
    const row = (path: string) => document.querySelector(`[data-project-path="${path}"]`);
    await expect.poll(() => row(HOME)).not.toBeNull();
    expect(row(HOME)).not.toHaveAttribute("data-project-icon", "repository");
    at(elsewhere);
    await expect.poll(() => row(TREE)).not.toBeNull();
    expect(row(TREE)).toHaveAttribute("data-project-icon", "repository");
    expect(row(TREE)).toHaveAttribute("title", "payments.worktrees/CRT-840, the worktree of this task");
    expect(row(TREE)).toHaveTextContent("CRT-840");
    expect(row(HOME)).toHaveAttribute("data-project-icon", "repository");
    expect(row(HOME)).toHaveAttribute("title", `Home, on main · ${HOME}`);
    at(home);
    await expect.poll(() => row(TREE)).toBeNull();
    expect(row(HOME)).not.toHaveAttribute("data-project-icon", "repository");
  });
});
