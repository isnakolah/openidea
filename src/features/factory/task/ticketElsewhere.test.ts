import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactorySnapshot, ProjectInfo, TaskCard } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { card, tableForTwo } from "../sample/table";
import type { InRepository, RepositorySummary } from "../shared/repositoryTypes";
import { useFactory } from "../store";
import { openEndpoint, openProjectFile } from "./ticket";

const world = vi.hoisted(() => ({
  active: null as unknown,
  run: vi.fn(async (_id: string, _arg?: unknown) => true),
  openFile: vi.fn(async () => {}),
  search: vi.fn(async (_root: string | null) => [] as unknown[]),
  notify: vi.fn(),
}));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openFile: world.openFile }),
  maybeEditorService: () => ({ activeInput: () => world.active }),
  notifications: () => ({ notify: world.notify }),
  searchEndpoints: world.search,
}));

const repository = (id: string, root: string | null, home = false) =>
  ({ id, name: id === "home" ? "orders" : id, root, home, work: "works" }) as RepositorySummary;
const placed = (id: number, where?: string): TaskCard & InRepository => ({ ...card(id), repository: where });
const factory = {
  ...tableForTwo(),
  cards: [placed(52), placed(61, "payments"), placed(62, "notify"), placed(63, "gone")],
  repositories: [
    repository("home", "/dev/orders", true),
    repository("payments", "/dev/payments"),
    repository("notify", null),
  ],
} as FactorySnapshot;
const inFront = (task: number) => (world.active = { kind: "factory.task", key: "t", data: { task, view: "place" } });
const refunds = { method: "POST", url: "/refunds/{id}", path: "/dev/payments/src/Refunds.cs", line: 11, col: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  world.active = null;
  world.search.mockResolvedValue([]);
  useProject.setState({ project: { root: "/dev/orders", name: "orders" } as ProjectInfo });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
});
afterEach(() => {
  useProject.setState({ project: null });
  useFactory.setState(useFactory.getInitialState(), true);
});

describe("a file a ticket names", () => {
  it.each([
    ["the project's for a task of home", 52, "/dev/orders/src/a.cs"],
    ["the repository's for a task elsewhere", 61, "/dev/payments/src/a.cs"],
  ])("is %s", async (_, task, path) => {
    inFront(task);
    await openProjectFile("src/a.cs");
    expect(world.openFile).toHaveBeenCalledWith(path);
  });

  it("is the project's on the page of a ticket that is no task", async () => {
    world.active = { kind: "factory.ticket", key: "k", data: { key: "CRT-733" } };
    await openProjectFile("src/a.cs");
    expect(world.openFile).toHaveBeenCalledWith("/dev/orders/src/a.cs");
  });

  it.each([
    [62, "notify has no folder on this computer."],
    [63, "gone has no folder on this computer."],
  ])("is never looked for in the project instead (#%i)", async (task, title) => {
    await openProjectFile("src/a.cs", task);
    await openEndpoint("GET", "/a", task);
    expect(world.openFile).not.toHaveBeenCalled();
    expect(world.search).not.toHaveBeenCalled();
    expect(world.notify).toHaveBeenCalledTimes(2);
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ title }));
  });

  it("is the open worktree's in a window on the task's own files, and home's stay home's", async () => {
    const root = "/dev/payments.worktrees/factory-orders-61";
    const there = { root, repositoryRoot: "/dev/payments", name: "payments" };
    useProject.setState({ project: there as ProjectInfo });
    await openProjectFile("src/a.cs", 61);
    expect(world.openFile).toHaveBeenLastCalledWith(`${there.root}/src/a.cs`);
    await openProjectFile("src/a.cs", 52);
    expect(world.openFile).toHaveBeenLastCalledWith("/dev/orders/src/a.cs");
  });
});

describe("an endpoint a ticket names", () => {
  it("is looked for in the task's repository, without the window of the project's own", async () => {
    world.search.mockResolvedValue([refunds]);
    await openEndpoint("POST", "/refunds/{refundId}", 61);
    expect(world.search).toHaveBeenCalledWith("/dev/payments");
    expect(world.run).not.toHaveBeenCalled();
    expect(world.openFile).toHaveBeenCalledWith(refunds.path, { selection: { line: 11, col: 4 } });
  });

  it("is said to be missing there", async () => {
    await openEndpoint("GET", "/refunds", 61);
    expect(world.notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "GET /refunds was not found in the code of payments." }),
    );
  });

  it("shows the Endpoints window for the project, as before", async () => {
    await openEndpoint("GET", "/orders", 52);
    expect(world.run).toHaveBeenCalledWith("endpoints.show");
    expect(world.search).toHaveBeenCalledWith("/dev/orders");
    expect(world.notify).not.toHaveBeenCalled();
  });
});
