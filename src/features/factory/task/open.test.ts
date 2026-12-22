import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { pickAgent, pickedAgent, useAgentPlace, type EditorInput } from "@/workbench/contributions";
import { task47 } from "../sample/task-others";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { activatePlace } from "../place/source";
import { editThere, goBack, openTask, showMessage, usePlace } from "./open";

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
vi.mock("@/workbench/contributions/shellServices", async (load) => {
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
  it("shows the task in the one tab, without leaving this checkout", async () => {
    await openTask(42);
    expect(world.active).toMatchObject({ kind: "factory.task", data: { task: 42, view: "place" } });
    expect(world.switchTo).not.toHaveBeenCalled();
    expect(pickedAgent()).toBe("task:42");
    expect(world.tabs.map((t) => t.input.key)).toContain(file.key);
  });

  it("always opens a task on its page, and the board as it was", async () => {
    await openTask(47);
    expect(world.active).toMatchObject({ data: { task: 47, view: "place" } });
    await goBack();
    expect(pickedAgent()).toBe("lead");
    expect(world.active).toMatchObject({ kind: "factory.board" });
  });

  it("goes back to All Live when that is where the person came from", async () => {
    pickAgent("lead", { view: "all" });
    await openTask(47);
    await goBack();
    expect(world.active).toMatchObject({ kind: "factory.live" });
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
    expect(world.windows.has("agents")).toBe(true);
  });
});
