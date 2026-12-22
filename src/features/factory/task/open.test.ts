import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import { task43Away, task47 } from "../sample/task-others";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { goBack, openTask, showMessage, usePlace } from "./open";

const world = vi.hoisted(() => ({
  root: "/main",
  tabs: [] as { input: { kind: string; key?: string; path?: string } }[],
  active: null as unknown,
  windows: new Set<string>(),
  run: vi.fn(async (_id: string, _arg?: unknown) => true),
  notify: vi.fn(),
  switchTo: vi.fn(),
}));

vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: { getState: () => ({ project: { root: world.root } }), subscribe: () => () => {} },
}));
vi.mock("@/workbench/contributions", async (load) => {
  const editors = {
    openInput: async (input: EditorInput) => {
      if (!world.tabs.some((t) => t.input.key === input.key)) world.tabs.push({ input });
      world.active = input;
    },
    closeInput: async (key: string) => void (world.tabs = world.tabs.filter((t) => t.input.key !== key)),
    openTabs: () => world.tabs,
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

const file: EditorInput = { kind: "file", key: "/main/a.ts", path: "/main/a.ts" };

beforeEach(() => {
  vi.clearAllMocks();
  world.root = "/main";
  world.tabs = [{ input: file }];
  world.active = file;
  world.windows = new Set(["factory-lead"]);
  usePlace.setState({ left: null, opened: [], show: null });
  useFactory.setState({ ...useFactory.getInitialState(), factory: tableForTwo() }, true);
  for (const id of Object.keys(tasks)) delete tasks[+id];
  tasks[47] = task47();
  const built = task42("09:30");
  tasks[42] = { ...built, workspace: { ...built.workspace, path: "/work/42" } };
  // On the desktop the worktree has a window of its own and this one stays as it is.
  world.switchTo.mockResolvedValue("there");
});

describe("opening and coming back", () => {
  it("returns to the tab, the panel and the caret that were left", async () => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.focus();
    await openTask(47);
    expect(world.active).toMatchObject({ kind: "factory.task", data: { task: 47, view: "place" } });
    expect(useFactory.getState().openTask).toBe(47);
    expect(document.activeElement).toBe(box);
    box.blur();
    await goBack();
    expect(world.active).toBe(file);
    expect(world.tabs.map((t) => t.input.key)).toEqual([file.key]);
    expect(world.windows.has("factory-lead")).toBe(true);
    expect(document.activeElement).toBe(box);
    expect(useFactory.getState().openTask).toBeNull();
    box.remove();
  });

  it("goes back past every task opened on the way", async () => {
    tasks[43] = task43Away();
    await openTask(47);
    useFactory.setState({ factory: tableForTwo({ host: { ...tableForTwo().host, connected: false } }) });
    await openTask(43);
    await goBack();
    expect(world.active).toBe(file);
    expect(world.tabs).toHaveLength(1);
  });

  it("leaves this window alone when the worktree has its own", async () => {
    await openTask(42);
    expect(world.switchTo).toHaveBeenCalledWith("/work/42", expect.any(String), expect.any(Function), {
      action: "factory.task.arrive",
      arg: { task: 42, from: "/main" },
    });
    expect(world.active).toBe(file);
    expect(useFactory.getState().openTask).toBeNull();
    expect(usePlace.getState().left).toBeNull();
  });

  it("follows the Builder once this window stands in the worktree", async () => {
    world.switchTo.mockImplementation(async (path: string, _name: string, whenOpen: () => Promise<void>) => {
      world.root = path;
      await whenOpen();
      return "here";
    });
    useFactory.setState({ factory: tableForTwo({ members: tasks[42]!.people }) });
    await openTask(42);
    expect(world.run).toHaveBeenCalledWith("agents.followSession", "sample-builder-1");
    expect(useFactory.getState()).toMatchObject({ openTask: 42, following: null });
    expect(usePlace.getState().left?.root).toBe("/main");
  });

  it("shows the task's page here when the switch did not happen", async () => {
    world.switchTo.mockResolvedValue(false);
    await openTask(42);
    expect(world.active).toMatchObject({ kind: "factory.task" });
  });

  it("says why a task can't be opened, and moves nothing", async () => {
    await openTask(99);
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error", body: "No such task" }));
    expect(world.active).toBe(file);
  });

  it("brings a message into view again when asked twice", async () => {
    await openTask(47);
    await showMessage("p2");
    const first = usePlace.getState().show;
    await showMessage("p2");
    expect(usePlace.getState().show).toEqual({ message: "p2", turn: first!.turn + 1 });
  });
});
