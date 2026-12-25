import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo, TaskCard, TaskDetail, Worktree } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { keepPlace, useWorkPlaces, type EditorInput } from "@/workbench/contributions";
import { builder1, lead, member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import type { InRepository, RepositorySummary } from "../shared/repositoryTypes";
import { followInput } from "../follow/kind";
import { useFollow } from "../follow/store";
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

const repository = (id: string, name: string, root: string | null, home = false) =>
  ({ id, name, root, home, work: "works", worktrees: root && `${root}.worktrees` }) as RepositorySummary;
const PAYMENTS = "/dev/payments";
const several = [repository("home", "orders", ROOT, true), repository("payments", "payments", PAYMENTS)];
const inPayments = (of: TaskCard) => ({ ...of, repository: "payments" }) as TaskCard & InRepository;
const paymentTrees = [
  tree(PAYMENTS, "develop", { main: true }),
  tree(`${PAYMENTS}.worktrees/CRT-733`, "fix/CRT-733-refuse-late-orders"),
  tree(`${PAYMENTS}.worktrees/factory-orders-71`, "factory/orders-71"),
  tree(`${PAYMENTS}.worktrees/factory-50`, "factory/50"),
  tree(`${PAYMENTS}.worktrees/pr-orders-12`, "feature/refunds"),
  tree(`${PAYMENTS}.worktrees/pr-8790`, "feature/other"),
];

describe("the places in several repositories", () => {
  const refuse = inPayments(card(70, { title: "Refuse there too", state: "building", ticket: "CRT-733" }));
  const refunds = inPayments(card(71, { title: "Refunds", state: "building" }));
  const look = inPayments(card(72, { state: "review", review: { pullRequest: 12 } as TaskCard["review"] }));
  const two = {
    ...factory,
    members: [],
    cards: [deposits, late, review, refuse, refunds, look],
    repositories: several,
  };
  const elsewhere = new Map([["payments", paymentTrees]]);
  const rootsOf = (places: ReturnType<typeof placesOf>) => Object.fromEntries(places.map((p) => [p.id, p.root]));

  it("have each task in its own repository, also where branches and folders have the same name", () => {
    expect(rootsOf(placesOf(project, two, none, listed, elsewhere))).toEqual({
      project: ROOT,
      "task:52": `${TREES}/CRT-733`,
      "task:50": `${TREES}/factory-50`,
      "pr:8790": `${TREES}/pr-8790`,
      "task:70": `${PAYMENTS}.worktrees/CRT-733`,
      "task:71": `${PAYMENTS}.worktrees/factory-orders-71`,
      "pr:12": `${PAYMENTS}.worktrees/pr-orders-12`,
    });
  });

  it("say which repository each is in, and nothing while home is alone", () => {
    const places = placesOf(project, two, none, listed, elsewhere);
    const of = (id: string) => places.find((p) => p.id === id)?.repository;
    expect(of("project")).toEqual({ id: "home", name: "orders", root: ROOT, home: true });
    expect(of("task:52")).toEqual(of("project"));
    expect(of("task:71")).toEqual({ id: "payments", name: "payments", root: PAYMENTS, home: false });
    expect(placesOf(project, factory, none, listed).every((p) => p.repository === null)).toBe(true);
  });

  it("never take a folder of home for a task whose repository is not known or was not read", () => {
    const lost = { ...late, repository: "gone" } as TaskCard & InRepository;
    expect(placesOf(project, { ...two, cards: [lost] }, none, listed, elsewhere).map((p) => p.id)).toEqual(["project"]);
    expect(placesOf(project, { ...two, cards: [refuse, refunds] }, none, listed).map((p) => p.id)).toEqual(["project"]);
  });

  it("know home's tasks by home's names in a window on a worktree elsewhere", () => {
    const there = { root: `${PAYMENTS}.worktrees/factory-orders-71`, name: "payments", repositoryRoot: PAYMENTS };
    const places = placesOf(there, two, none, paymentTrees, new Map([["home", listed]]));
    expect(rootsOf(places)).toMatchObject({
      project: there.root,
      "task:50": `${TREES}/factory-50`,
      "task:70": `${PAYMENTS}.worktrees/CRT-733`,
    });
    expect(places[0]!.repository?.id).toBe("payments");
    expect(placeOfInput(followInput({ type: "task", task: 70 }), places, two, none)).toBe("task:70");
    expect(places.some((p) => p.id === "task:71")).toBe(false);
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
    ["a task that is followed", followInput({ type: "task", task: 52 }), "task:52"],
    ["a followed task without a folder", followInput({ type: "task", task: 49 }), "project"],
    ["everyone", followInput({ type: "everyone" }), "project"],
    ["the Lead", followInput({ type: "lead" }), "project"],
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

  it("goes with what the Follow tab shows, and back to the tab before it", async () => {
    start();
    await settle();
    show(file(`${TREES}/factory-50/a.cs`));
    useFollow.setState({ target: { type: "task", task: 52 } });
    // Following alone moves nothing.
    expect(told().tab).toBe("task:50");
    show(followInput({ type: "task", task: 52 }));
    expect(told().tab).toBe("task:52");
    // Another one in the same tab: its input is still the first.
    useFollow.setState({ target: { type: "task", task: 50 } });
    expect(told().tab).toBe("task:50");
    useFollow.setState({ target: { type: "everyone" } });
    expect(told().tab).toBe("project");
    show(file(`${TREES}/factory-50/a.cs`));
    expect(told().tab).toBe("task:50");
    useFollow.setState({ target: null });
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

  it("reads the worktrees of each repository a task is in, and keeps what it knew when one can't be read", async () => {
    const refunds = inPayments(card(71, { title: "Refunds", state: "building" }));
    const answer = async (at: string | null) => (at === null ? listed : paymentTrees);
    world.trees.mockImplementation(answer);
    const unused = repository("notify", "notify", "/dev/notify");
    const two = { ...factory, repositories: [...several, unused] };
    useFactory.setState({ factory: two });
    start();
    await settle();
    expect(world.trees.mock.calls).toEqual([[null]]);

    vi.useFakeTimers();
    useFactory.setState({ factory: { ...two, cards: [...two.cards, refunds] } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(world.trees.mock.calls.slice(1)).toEqual([[null], [PAYMENTS]]);
    const root = () => told().places.find((p) => p.id === "task:71")?.root;
    expect(root()).toBe(`${PAYMENTS}.worktrees/factory-orders-71`);

    world.trees.mockImplementation(async (at: string | null) => {
      if (at !== null) throw new Error("out of reach");
      return listed;
    });
    world.events.get("vcsChanged")!();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(root()).toBe(`${PAYMENTS}.worktrees/factory-orders-71`);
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
