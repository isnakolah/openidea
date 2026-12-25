import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { pickedAgent, useAgentPlace, type EditorInput } from "@/workbench/contributions";
import { task47 } from "../sample/task-others";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { activatePlace } from "../place/source";
import { canGoBack, editThere, goBack, openTask, showMessage, usePlace } from "./open";
import { ticketInput } from "./places";
import { openTaskSubView } from "./taskViews";

const world = vi.hoisted(() => ({
  root: "/main",
  tabs: [] as { input: { kind: string; key?: string; path?: string } }[],
  active: null as unknown,
  windows: new Set<string>(),
  run: vi.fn(async (_id: string, _arg?: unknown) => true),
  notify: vi.fn(),
  switchTo: vi.fn(),
  openFile: vi.fn(),
}));

vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: { getState: () => ({ project: { root: world.root } }), subscribe: () => () => {} },
}));
vi.mock("@/workbench/contributions/shellServices", async (load) => {
  const editors = {
    openInput: async (input: EditorInput) => {
      if (!world.tabs.some((t) => t.input.key === input.key)) world.tabs.push({ input });
      world.active = input;
    },
    closeInput: async (key: string) => void (world.tabs = world.tabs.filter((t) => t.input.key !== key)),
    openTabs: () => world.tabs,
    openFile: world.openFile,
    activeInput: () => world.active,
  };
  return {
    ...(await load<object>()),
    editorService: () => editors,
    maybeEditorService: () => editors,
    notifications: () => ({ notify: world.notify }),
    toolWindowService: () => ({
      show: (id: string) => void world.windows.add(id),
      hide: (id: string) => void world.windows.delete(id),
      isVisible: (id: string) => world.windows.has(id),
    }),
  };
});
vi.mock("@/workbench/switchCheckout", () => ({
  isOpenHere: (path: string) => path === world.root,
  switchCheckout: world.switchTo,
}));

const tasks: Record<number, TaskDetail> = {};
vi.mock("../client", () => ({
  factoryClient: () => ({
    task: async (id: number) => tasks[id] ?? Promise.reject(new Error("No such task")),
    snapshot: async () => null,
  }),
}));

/** A tab an earlier version kept for one page of a task. */
const earlier = (task: number, key: string): EditorInput => ({
  kind: "factory.task",
  key,
  data: { task, view: "changes" },
});
const file: EditorInput = { kind: "file", key: "/main/a.ts", path: "/main/a.ts" };

beforeEach(() => {
  vi.clearAllMocks();
  world.root = "/main";
  world.tabs = [{ input: file }];
  world.active = file;
  world.windows = new Set();
  usePlace.setState({ from: null, show: null, land: null });
  useAgentPlace.setState({ picked: null, views: {}, side: null });
  useFactory.setState({ ...useFactory.getInitialState(), factory: tableForTwo() }, true);
  for (const id of Object.keys(tasks)) delete tasks[+id];
  tasks[47] = task47();
  const built = task42("09:30");
  tasks[42] = { ...built, workspace: { ...built.workspace, path: "/work/42" } };
});

let off = () => {};
beforeEach(() => (off = activatePlace()));
afterEach(() => off());

describe("opening and coming back", () => {
  it("shows the task in a tab of its own, without leaving this checkout", async () => {
    await openTask(42);
    expect(world.active).toMatchObject({ kind: "factory.task", data: { task: 42, view: "place" } });
    expect(world.switchTo).not.toHaveBeenCalled();
    expect(pickedAgent()).toBe("task:42");
    expect(world.tabs.map((t) => t.input.key)).toContain(file.key);
  });

  it("shows every page of a task in its one tab", async () => {
    world.tabs.push({ input: earlier(42, "factory.task:42:changes:B:A") });
    world.tabs.push({ input: earlier(41, "factory.task:41:changes") });
    await openTaskSubView(42, "changes", { path: "src/a.ts" });
    expect(world.active).toMatchObject({ key: "factory.task:42", data: { task: 42, view: "changes" } });
    await openTaskSubView(42, null);
    expect(world.active).toMatchObject({ key: "factory.task:42", data: { task: 42, view: "place" } });
    expect(world.tabs.map((t) => t.input.key)).toEqual([file.key, "factory.task:41:changes", "factory.task:42"]);
  });

  it("always opens a task on its page, and the board as it was", async () => {
    await openTask(47);
    expect(world.active).toMatchObject({ data: { task: 47, view: "place" } });
    await goBack();
    expect(pickedAgent()).toBe("lead");
    expect(world.active).toMatchObject({ kind: "factory.board" });
  });

  it("goes back one step at a time: from a view to the task, from the task to the board", async () => {
    await openTask(42);
    expect(usePlace.getState().land).toBe("factory.task:42");
    await openTaskSubView(42, "changes");
    await goBack();
    expect(world.active).toMatchObject({ kind: "factory.task", data: { task: 42, view: "place" } });
    expect(usePlace.getState().land).toBe("factory.task:42");
    await goBack();
    expect(world.active).toMatchObject({ kind: "factory.board" });
  });

  it("goes back from the page of a ticket that is no task", async () => {
    useFactory.setState({ openTask: null });
    expect(canGoBack()).toBe(false);
    world.active = ticketInput("CRT-820");
    expect(canGoBack()).toBe(true);
    await goBack();
    expect(world.active).toMatchObject({ kind: "factory.board" });
  });

  it("takes a tab saved on the Live view of before for the overview: one step back leads to the work", async () => {
    await openTask(47);
    world.active = { kind: "factory.task", key: "factory.task:47", data: { task: 47, view: "live" } };
    await goBack();
    expect(world.active).toMatchObject({ kind: "factory.board" });
  });

  it("goes into the task's own files only when asked, and back out of them", async () => {
    world.switchTo.mockImplementation(async (path: string, _name?: string, whenOpen?: () => Promise<void>) => {
      world.root = path;
      await whenOpen?.();
      return "here";
    });
    await editThere(42);
    expect(world.switchTo).toHaveBeenCalledWith("/work/42", expect.any(String), expect.any(Function), {
      action: "factory.task.arrive",
      arg: { task: 42, from: "/main" },
    });
    expect(usePlace.getState().from).toBe("/main");
    await goBack();
    expect(world.root).toBe("/main");
    expect(usePlace.getState().from).toBeNull();
  });

  it("goes on there in the file it was asked from", async () => {
    world.switchTo.mockImplementation(async (path: string, _name?: string, whenOpen?: () => Promise<void>) => {
      world.root = path;
      await whenOpen?.();
      return "here";
    });
    const place = { path: "/work/42/src/a.ts", line: 6, col: 2 };
    await editThere(42, { file: place });
    expect(world.switchTo.mock.lastCall?.[3]).toEqual({
      action: "factory.task.arrive",
      arg: { task: 42, from: "/main", file: place },
    });
    expect(world.openFile).toHaveBeenCalledWith(place.path, { selection: { line: 6, col: 2 } });
  });

  it("starts the merge in the task's own files, once they are here", async () => {
    world.switchTo.mockImplementation(async (path: string, _name?: string, whenOpen?: () => Promise<void>) => {
      world.root = path;
      await whenOpen?.();
      return "here";
    });
    await editThere(42, { merge: "main" });
    expect(world.run).toHaveBeenCalledWith("vcs.mergeBranch", { branch: "main", repo: "/work/42" });
    world.switchTo.mockClear();
    const factory = tableForTwo();
    const landing = { type: "pullRequest" as const, target: null };
    useFactory.setState({ factory: { ...factory, delegation: { ...factory.delegation, landing } } });
    await editThere(42, { merge: "main" });
    expect(world.switchTo).not.toHaveBeenCalled();
    expect(world.run).toHaveBeenLastCalledWith("vcs.mergeBranch", {
      branch: "main",
      repo: "/work/42",
      remote: "origin",
    });
  });

  it("merges what the host of the repository has for a task elsewhere, however home lands its work", async () => {
    const elsewhere = { ...tasks[42]!.card, repository: "payments" };
    const factory = tableForTwo();
    const cards = factory.cards.map((c) => (c.id === 42 ? elsewhere : c));
    tasks[42] = { ...tasks[42]!, card: elsewhere };
    useFactory.setState({ factory: { ...factory, cards } });
    world.root = "/work/42";
    await editThere(42, { merge: "develop" });
    expect(world.run).toHaveBeenLastCalledWith("vcs.mergeBranch", {
      branch: "develop",
      repo: "/work/42",
      remote: "origin",
    });
  });

  it("says so when the files can't be opened here", async () => {
    world.switchTo.mockResolvedValue(false);
    await editThere(42);
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "warning" }));
  });

  it("says why a task can't be opened, and moves nothing", async () => {
    await openTask(99);
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error", body: "No such task" }));
    expect(world.active).toBe(file);
  });

  it("brings a message into view again when asked twice", async () => {
    await openTask(47);
    await vi.waitFor(() => expect(useFactory.getState().details.has(47)).toBe(true));
    await showMessage("p2");
    const first = usePlace.getState().show;
    await showMessage("p2");
    expect(usePlace.getState().show).toEqual({ message: "p2", turn: first!.turn + 1 });
  });

  it("shows a message of a task in the task's activity, without opening the agents window", async () => {
    await openTask(47);
    await vi.waitFor(() => expect(useFactory.getState().details.has(47)).toBe(true));
    await openTaskSubView(47, "changes");
    world.windows.clear();
    await showMessage("p2");
    expect(world.active).toMatchObject({ data: { task: 47, view: "place" } });
    expect(usePlace.getState().show?.message).toBe("p2");
    expect(world.windows.has("agents")).toBe(false);
  });

  it("opens the agents window for what was said to the Lead", async () => {
    const [said] = useFactory.getState().factory!.leadTalk.filter((m) => m.task === null);
    await showMessage(said!.id);
    expect(usePlace.getState().show?.message).toBe(said!.id);
    expect(world.windows.has("agents")).toBe(true);
  });
});
