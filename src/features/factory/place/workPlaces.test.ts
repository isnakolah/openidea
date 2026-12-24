import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo, TaskCard, TaskDetail, Worktree } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { keepPlace, useWorkPlaces, type EditorInput } from "@/workbench/contributions";
import { builder1, lead, member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { useFactory } from "../store";
import { placeOfInput, placesOf, startWorkPlaces } from "./workPlaces";

const world = vi.hoisted(() => ({
  active: null as unknown,
  changed: new Set<() => void>(),
  trees: vi.fn(),
  events: new Map<string, () => void>(),
}));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<object>()),
  call: async (answer: Promise<unknown>) => answer,
  commands: { vcsWorktrees: world.trees },
  onIdeEvent: (type: string, run: () => void) => {
    world.events.set(type, run);
    return () => world.events.delete(type);
  },
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  maybeEditorService: () => ({
    activeInput: () => world.active,
    onActiveInputChange: (run: () => void) => {
      world.changed.add(run);
      return () => world.changed.delete(run);
    },
  }),
}));

const ROOT = "/dev/orders";
const TREES = "/dev/orders.worktrees";
const tree = (path: string, branch: string | null, over: Partial<Worktree> = {}): Worktree => ({
  path,
  branch,
  head: "a1b2c3d",
  main: false,
  locked: false,
  prunable: false,
  ...over,
});
const main = tree(ROOT, "main", { main: true });

const project = { root: ROOT, name: "orders" };
const late = card(52, { title: "Refuse orders after closing", state: "review", ticket: "CRT-733" });
const deposits = card(50, { title: "Card deposits", state: "building" });
const waiting = card(49, { title: "Waiting list", state: "building" });
const review = card(61, {
  title: "Send receipts by mail",
  state: "review",
  review: { pullRequest: 8790 } as TaskCard["review"],
});
const team = [
  lead,
  { ...builder1, task: 50, worktree: `${TREES}/factory-50`, branch: "factory/50" },
  member("tester", 1, { task: 52, worktree: `${TREES}/check-52` }),
];
const factory = { ...tableForTwo(), cards: [deposits, late, review, waiting, card(47)], members: team };
const none: ReadonlyMap<number, TaskDetail> = new Map();
const listed = [
  main,
  tree(`${TREES}/CRT-733`, "fix/CRT-733-refuse-late-orders"),
  tree(`${TREES}/factory-50`, "factory/50"),
  tree(`${TREES}/pr-8790`, "feature/receipts"),
  tree(`${TREES}/land-49`, null),
];

const open = (kind: string, over: Partial<EditorInput> = {}): EditorInput => ({ kind, key: kind, ...over });
const taskTab = (task: number) => open("factory.task", { data: { task, view: "place" } });
const file = (path: string) => open("file", { path });

describe("the places", () => {
  const places = placesOf(project, factory, none, listed);

  it("are the project, then the tasks with a folder by how far they are, and the review last", () => {
    expect(places.map((p) => [p.id, p.ref, p.root, p.branch, p.order])).toEqual([
      ["project", "orders", ROOT, "main", 0],
      ["task:52", "CRT-733", `${TREES}/CRT-733`, "fix/CRT-733-refuse-late-orders", 1],
      ["task:50", "#50", `${TREES}/factory-50`, "factory/50", 2],
      ["pr:8790", "PR 8790", `${TREES}/pr-8790`, "feature/receipts", 3],
    ]);
    expect(places.map((p) => p.isProject)).toEqual([true, false, false, false]);
  });

  it("say a ticket's key once where its title has it too", () => {
    const named = { ...factory, cards: factory.cards.map((c) => (c.id === 52 ? { ...c, title: "CRT-733: Late" } : c)) };
    expect(placesOf(project, named, none, listed)[1]).toMatchObject({ ref: "CRT-733", title: "Late" });
  });

  it("put the higher number first where two are as far", () => {
    const second = member("builder", 2, { task: 49, worktree: `${TREES}/factory-49` });
    const both = { ...factory, members: [...team, second] };
    expect(placesOf(project, both, none, listed).map((p) => p.id)).toEqual([
      "project",
      "task:52",
      "task:50",
      "task:49",
      "pr:8790",
    ]);
  });

  it("take the folder from the task itself before anybody's guess", () => {
    const workspace = { state: "ready" as const, path: "/w/late", branch: "late", note: null, running: null };
    const details = new Map([[52, detailOf(late, { workspace })]]);
    expect(placesOf(project, factory, details, listed)[1]).toMatchObject({ root: "/w/late", branch: "late" });
  });

  it("leave out what has no folder: not begun, done, cleaned up, or only somebody else's of a like name", () => {
    const like = [
      main,
      tree(`${TREES}/CRT-7331`, "fix/CRT-7331-other"),
      tree("/dev/mine/CRT-733", "CRT-733"),
      tree(`${TREES}/pr-8790`, null, { prunable: true }),
    ];
    expect(placesOf(project, factory, none, like).map((p) => p.id)).toEqual(["project", "task:50"]);
    expect(placesOf(project, factory, none).map((p) => p.id)).toEqual(["project", "task:50"]);
    const done = { ...factory, cards: factory.cards.map((c) => ({ ...c, state: "done" as const })) };
    expect(placesOf(project, done, none, listed).map((p) => p.id)).toEqual(["project"]);
  });

  it("give one folder to one task when two have the same ticket", () => {
    const again = card(57, { title: "Late orders again", state: "building", ticket: "CRT-733" });
    const two = { ...factory, cards: [again, ...factory.cards] };
    expect(placesOf(project, two, none, listed).filter((p) => p.ref.startsWith("CRT-733"))).toMatchObject([
      { id: "task:52" },
    ]);
  });

  it("are the same folder of each worktree when the project is a folder in its repository", () => {
    const shop = { root: "/dev/mono/shop", name: "shop" };
    const trees = [
      tree("/dev/mono", "main", { main: true }),
      tree("/dev/mono/shop.worktrees/CRT-733", "fix/CRT-733-x"),
    ];
    expect(placesOf(shop, { ...factory, members: [] }, none, trees)).toMatchObject([
      { root: "/dev/mono/shop", branch: "main" },
      { id: "task:52", root: "/dev/mono/shop.worktrees/CRT-733/shop" },
    ]);
  });

  it("have the task's worktree once when it is what the window has open", () => {
    const there = { root: `${TREES}/CRT-733`, name: "CRT-733", repositoryRoot: ROOT };
    expect(placesOf(there, factory, none, listed).map((p) => p.id)).toEqual(["project", "task:50", "pr:8790"]);
  });
});

describe("the place of the open tab", () => {
  const places = placesOf(project, factory, none, listed);
  it.each([
    ["nothing", null, "project"],
    ["the board", open("factory.board"), "project"],
    ["a task with a worktree", taskTab(52), "task:52"],
    ["a task without one", taskTab(49), "project"],
    ["the ticket of a task", open("factory.ticket", { data: { key: "CRT-733" } }), "task:52"],
    ["a review", taskTab(61), "pr:8790"],
    ["a file of the project", file(`${ROOT}/src/Shop.cs`), "project"],
    ["a file in a worktree", file(`${TREES}/CRT-733/src/Shop.cs`), "task:52"],
    ["a file in what the Tester tests", file(`${TREES}/check-52/src/Shop.cs`), "task:52"],
    ["a console in a worktree", open("run.console", { data: { cwd: `${TREES}/factory-50` } }), "task:50"],
    ["a file from anywhere", file("/etc/hosts"), "project"],
    ["a folder with a longer name", file(`${ROOT}-old/a.cs`), "project"],
  ])("is right for %s", (_, input, place) => {
    expect(placeOfInput(input, places, factory, none)).toBe(place);
  });
});

describe("telling the IDE", () => {
  let stops: (() => void)[] = [];
  const start = () => {
    const stop = startWorkPlaces();
    stops.push(stop);
    return stop;
  };
  const show = (input: EditorInput | null) => {
    world.active = input;
    world.changed.forEach((run) => run());
  };
  const told = () => useWorkPlaces.getState();
  const settle = () => vi.waitFor(() => expect(told().places.some((p) => p.id === "task:52")).toBe(true));

  beforeEach(() => {
    localStorage.clear();
    world.active = null;
    world.trees.mockReset().mockResolvedValue(listed);
    useProject.setState({ project: { root: ROOT, name: "orders" } as ProjectInfo });
    useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  });
  afterEach(() => {
    stops.forEach((stop) => stop());
    stops = [];
    vi.useRealTimers();
    useProject.setState({ project: null });
    useFactory.setState(useFactory.getInitialState(), true);
  });

  it("follows the tab", async () => {
    start();
    await settle();
    expect(told()).toMatchObject({ factory: true, tab: "project" });
    show(taskTab(52));
    expect(told().tab).toBe("task:52");
    show(file(`${TREES}/factory-50/a.cs`));
    expect(told().tab).toBe("task:50");
    show(null);
    expect(told().tab).toBe("project");
  });

  it("leaves a place that was chosen to stay", async () => {
    start();
    await settle();
    keepPlace("task:50");
    show(taskTab(52));
    expect(told()).toMatchObject({ tab: "task:52", kept: "task:50" });
    useFactory.setState({ factory: { ...factory, cards: factory.cards.filter((c) => c.id !== 50) } });
    expect(told().kept).toBeNull();
  });

  it("tells thirty tasks at once for one change, and nothing when nothing changed", async () => {
    const cards = Array.from({ length: 30 }, (_, i) => card(100 + i, { state: "building" }));
    const members = cards.map((c, i) => member("builder", i + 1, { task: c.id, worktree: `${TREES}/factory-${c.id}` }));
    world.trees.mockResolvedValue([main]);
    start();
    await vi.waitFor(() => expect(told().places[0]?.branch).toBe("main"));
    const heard = vi.fn();
    const off = useWorkPlaces.subscribe(heard);
    useFactory.setState({ factory: { ...factory, cards, members } });
    expect(told().places).toHaveLength(31);
    expect(heard).toHaveBeenCalledTimes(1);
    useFactory.setState({ factory: { ...factory, cards: [...cards], members: [...members] } });
    useFactory.setState({ selected: 101 });
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });

  it("tells the branch of every place, and the new one after a checkout", async () => {
    start();
    await settle();
    const branches = () => Object.fromEntries(told().places.map((p) => [p.id, p.branch]));
    expect(branches()).toEqual({
      project: "main",
      "task:52": "fix/CRT-733-refuse-late-orders",
      "task:50": "factory/50",
      "pr:8790": "feature/receipts",
    });
    vi.useFakeTimers();
    const now: Record<string, string> = { main: "release", "factory/50": "deposits" };
    world.trees.mockResolvedValue(listed.map((t) => ({ ...t, branch: now[t.branch ?? ""] ?? t.branch })));
    world.events.get("vcsChanged")!();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(branches()).toMatchObject({ project: "release", "task:50": "deposits" });
  });

  it("asks Git once after a burst of changes", async () => {
    start();
    await settle();
    vi.useFakeTimers();
    for (let i = 0; i < 5; i++) world.events.get("vcsChanged")!();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(world.trees).toHaveBeenCalledTimes(2);
  });

  it("asks nothing and has no places in a project without a factory", () => {
    useFactory.setState({ factory: null });
    start();
    expect(world.trees).not.toHaveBeenCalled();
    expect(told()).toMatchObject({ factory: false, tab: null, places: [] });
  });

  it("works without Git", async () => {
    world.trees.mockRejectedValue(new Error("no repository"));
    start();
    await vi.waitFor(() => expect(world.trees).toHaveBeenCalled());
    expect(told().places.map((p) => p.id)).toEqual(["project", "task:50"]);
  });

  it("tells once when it is started twice, and stops with the last one", async () => {
    const [first, second] = [start(), start()];
    await settle();
    expect(world.trees).toHaveBeenCalledTimes(1);
    expect(world.changed.size).toBe(1);
    first();
    first();
    show(taskTab(52));
    expect(told().tab).toBe("task:52");
    second();
    expect(world.changed.size).toBe(0);
    expect(told()).toMatchObject({ factory: false, places: [] });
    useFactory.setState({ factory: { ...factory, cards: [] } });
    show(taskTab(50));
    expect(told()).toMatchObject({ factory: false, tab: null, places: [] });
  });
});
