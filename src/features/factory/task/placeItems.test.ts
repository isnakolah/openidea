import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { TaskDetail, WaitingStart } from "@/platform/ipc";
import { placeItems, type WorkPlace } from "@/workbench/contributions";
import { flowScenes } from "../sample/flows";
import { inUse } from "../sample/limits";
import { useFactory } from "../store";
import { registerTaskPlaceItems } from "./placeItems";

const world = vi.hoisted(() => ({ notify: vi.fn(), task: vi.fn(), startNow: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));
vi.mock("../client", () => ({
  factoryClient: () => ({ task: world.task, startNow: world.startNow, snapshot: world.snapshot }),
}));
vi.mock("./taskViews", () => ({ openTaskSubView: vi.fn() }));

const place = (over: Partial<WorkPlace> = {}): WorkPlace => ({
  id: "task:52",
  root: "/dev/orders.worktrees/CRT-733",
  ref: "CRT-733",
  title: "Refuse orders after closing",
  branch: "fix/CRT-733",
  task: 52,
  isProject: false,
  order: 1,
  ...over,
});
const project = place({ id: "project", root: "/dev/orders", ref: "orders", task: null, isProject: true });

const scene = flowScenes.Flow!();
const detail = scene.tasks![52]!;
const factory = scene.factory!;
const known = (value: TaskDetail) => useFactory.setState({ factory, details: new Map([[52, value]]) });

const done: { id: string; arg: unknown }[] = [];
setContext("projectOpen", true);
for (const id of ["factory.flows.show", "factory.flows.run", "factory.task.checks", "factory.checks.rerun"])
  registerAction({ id, title: id, run: ({ arg }) => void done.push({ id, arg }) });

let off = () => {};
beforeEach(() => {
  vi.clearAllMocks();
  done.length = 0;
  world.task.mockResolvedValue(detail);
  world.startNow.mockResolvedValue(undefined);
  world.snapshot.mockResolvedValue(factory);
  known(detail);
  off = registerTaskPlaceItems();
});
afterEach(() => off());

describe("what starts in one task only", () => {
  it("is each of its flows, with its steps, and its checks", () => {
    const flow = detail.flows![0]!;
    const said = placeItems(place()).map((i) => [i.label, i.detail]);
    expect(said[0]).toEqual([flow.title, `API flow, ${flow.steps.length} steps`]);
    expect(said.at(-1)).toEqual([
      "Acceptance checks",
      detail.checks.length === 1 ? "1 criterion" : `${detail.checks.length} criteria`,
    ]);
    expect(said).toHaveLength(detail.flows!.length + 1);
  });

  it("counts one step and one criterion as one", () => {
    const flow = detail.flows![0]!;
    known({ ...detail, checks: detail.checks.slice(0, 1), flows: [{ ...flow, steps: flow.steps.slice(0, 1) }] });
    expect(placeItems(place()).map((i) => i.detail)).toEqual(["API flow, 1 step", "1 criterion"]);
  });

  it("is nothing in the project, without a factory, for a task that was not read, and once it is off", () => {
    expect(placeItems(project)).toEqual([]);
    expect(placeItems(place({ id: "task:7", task: 7 }))).toEqual([]);
    useFactory.setState({ factory: null });
    expect(placeItems(place())).toEqual([]);
    known(detail);
    off();
    expect(placeItems(place())).toEqual([]);
  });

  it("finds the task that reviews a pull request", () => {
    const [card, ...rest] = factory.cards;
    const review = { ...card!, id: 52, review: { pullRequest: 8790 } } as typeof card;
    useFactory.setState({ factory: { ...factory, cards: [review!, ...rest.filter((c) => c.id !== 52)] } });
    const pull = place({ id: "pr:8790", ref: "PR 8790", task: null });
    expect(placeItems(pull).length).toBeGreaterThan(0);
    expect(placeItems(place({ id: "pr:1", task: null }))).toEqual([]);
  });

  it("opens the view that shows how it goes, then runs", async () => {
    const items = placeItems(place());
    const { file } = detail.flows![0]!;
    items[0]!.run();
    await vi.waitFor(() => expect(done).toHaveLength(2));
    expect(done).toEqual([
      { id: "factory.flows.show", arg: { task: 52, path: file } },
      { id: "factory.flows.run", arg: { task: 52, file } },
    ]);
    done.length = 0;
    items.at(-1)!.run();
    await vi.waitFor(() => expect(done).toHaveLength(2));
    expect(done.map((d) => d.id)).toEqual(["factory.task.checks", "factory.checks.rerun"]);
  });
});

describe("the starts that wait", () => {
  const start = (over: Partial<WaitingStart>): WaitingStart => ({
    kind: "server",
    task: null,
    member: null,
    what: null,
    reason: "memory",
    text: "Memory is full.",
    sinceMs: 0,
    ...over,
  });
  const queue = [
    start({ id: "w1", yours: true, config: "Orders API", place: "orders" }),
    start({ id: "w2", kind: "check", task: 52, member: "Tester-1", what: "Order Tests" }),
    start({ kind: "task", task: 53 }),
    start({ id: "w3", kind: "build", task: 52, reason: "spend" }),
  ];
  const full = () => {
    const limited = { ...factory, ...inUse(factory, true) };
    return { ...limited, usage: { ...limited.usage, queue } };
  };
  const follow = (at: WorkPlace | null = null) => {
    const changed = vi.fn();
    const until = new AbortController();
    void executeAction("factory.starts.follow", { place: at, signal: until.signal, changed });
    return { changed, until };
  };

  it("are told with the limit and its numbers, runs and checks only", () => {
    useFactory.setState({ factory: full() });
    const { changed } = follow();
    expect(changed).toHaveBeenCalledTimes(1);
    const { why, starts } = changed.mock.calls[0]![0] as { why: string; starts: Record<string, unknown>[] };
    expect(why).toBe("Memory is at its limit, 4 of 4 GB");
    expect(starts).toHaveLength(3);
    // Memory can be passed once, money is answered first.
    expect(starts.map((s) => s.passable)).toEqual([true, true, false]);
    expect(starts[0]).toMatchObject({ id: "w1", name: "Orders API", yours: true, task: null, role: null });
    expect(starts[1]).toMatchObject({ id: "w2", name: "Order Tests", yours: false, task: 52, role: "tester" });
  });

  it("are told again when they change, until nobody asks any more", () => {
    const { changed, until } = follow();
    expect(changed.mock.calls[0]![0]).toEqual({ why: null, starts: [] });
    useFactory.setState({ factory: full() });
    expect(changed).toHaveBeenCalledTimes(2);
    until.abort();
    useFactory.setState({ factory });
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("read the task of the place that is shown, once it is missing", async () => {
    useFactory.setState({ details: new Map() });
    const { changed } = follow(place());
    expect(world.task).toHaveBeenCalledWith(52);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    follow(place());
    follow(project);
    expect(world.task).toHaveBeenCalledTimes(1);
  });

  it("go past the limit once, or say why not", async () => {
    useFactory.setState({ factory: full() });
    await executeAction("factory.starts.now", { id: "w1", name: "Orders API" });
    expect(world.startNow).toHaveBeenCalledWith("w1");
    expect(world.notify.mock.calls[0]![0]).toMatchObject({
      level: "info",
      title: "Orders API started past the memory limit.",
    });
    world.notify.mockClear();
    world.startNow.mockRejectedValue(new Error("It has begun already"));
    await executeAction("factory.starts.now", { id: "w1", name: "Orders API" });
    expect(world.notify).toHaveBeenCalledTimes(1);
    expect(world.notify.mock.calls[0]![0]).toMatchObject({ level: "error", body: "It has begun already" });
  });
});
