/** Who the keys act on: the chat at work or not, the task followed or not, and which tab is in front. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, getAction, registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { FactorySnapshot } from "@/platform/ipc";
import {
  follower,
  provideEditorService,
  provideNotificationService,
  provideWindowFollow,
  type EditorInput,
  type EditorService,
} from "@/workbench/contributions";
import { lead, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { activateFollow } from "./activate";
import { backToWork, openFollow, showFollow } from "./go";
import { factoryFollower } from "./key";
import { FOLLOW_KIND, followInput } from "./kind";
import { resetLook } from "./looked";
import { follow, showStep, useFollow } from "./store";
import { running, step } from "./testing";
import type { FollowEvent } from "./types";

const client = vi.hoisted(() => ({
  follow: vi.fn(),
  cancel: vi.fn(),
  steps: vi.fn(),
  step: vi.fn(),
  picture: vi.fn(),
}));
vi.mock("./client", async (real) => ({ ...(await real<object>()), followClient: () => client }));
const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));

const input = (kind: string, data?: unknown): EditorInput => ({ kind, key: kind, data });
const BOARD = input("factory.board");
const FILE = input("file");
const TASK = input("factory.task", { task: 52, view: "place" });

let tabs: EditorInput[] = [];
const openInput = vi.fn(async (one: EditorInput) => {
  tabs = [one, ...tabs.filter((t) => t.key !== one.key)];
});
const closeInput = vi.fn(async (key: string) => {
  tabs = tabs.filter((t) => t.key !== key);
  return true;
});
const editor = {
  activeInput: () => tabs[0] ?? null,
  openTabs: () => tabs.map((t, i) => ({ input: t, title: t.key, icon: "", lastActive: tabs.length - i })),
  openInput,
  closeInput,
} as unknown as EditorService;
const inFront = () => tabs[0]?.kind;
const notify = vi.fn();

const builder = member("builder", 5, { state: "working", task: 52, sinceMs: 1 });
const other = member("builder", 1, { state: "working", task: 49, sinceMs: 1 });
const cards = [
  card(52, { title: "Refuse orders", ticket: "ORD-733", state: "building", people: ["Builder-5"] }),
  card(49, { state: "building", people: ["Builder-1"] }),
  card(47, { state: "planned" }),
];
const factory = (over: Partial<FactorySnapshot> = {}): FactorySnapshot =>
  tableForTwo({ cards, setAside: [], members: [lead, builder, other], decisions: [], modelTrouble: [], ...over });

let chatWorks = false;
let tell: (event: FollowEvent) => void = () => {};
let disposers: (() => void)[] = [];
const target = () => useFollow.getState().target;
const settled = () => new Promise((done) => setTimeout(done, 0));
const tellSteps = (n: number) =>
  tell({
    type: "steps",
    page: {
      steps: Array.from({ length: n }, (_, i) => step(i + 1, i === n - 1 ? running : {})),
      total: n,
      more: false,
    },
    body: null,
  });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetLook();
  tabs = [FILE, BOARD];
  chatWorks = false;
  client.follow.mockImplementation((_target: unknown, _request: unknown, onEvent: typeof tell) => {
    tell = onEvent;
    return new Promise(() => {});
  });
  client.step.mockReturnValue(new Promise(() => {}));
  host.act.mockResolvedValue({ task: null });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  provideEditorService(editor);
  provideNotificationService({ notify } as never);
  setContext("factoryOpen", true);
  useFactory.setState({ ...useFactory.getInitialState(), factory: factory() }, true);
  disposers = [activateFollow(), provideWindowFollow(() => chatWorks)];
});
afterEach(() => {
  disposers.reverse().forEach((d) => d());
  provideEditorService(undefined);
  setContext("factoryOpen", false);
  useFactory.setState(useFactory.getInitialState(), true);
});

describe("who has the keys", () => {
  it.each([
    // The chat works, a task is followed, the tab in front, and whether the factory has the keys.
    [false, false, FILE, true],
    [false, true, FILE, true],
    [false, true, followInput({ type: "task", task: 52 }), true],
    [true, false, FILE, false],
    [true, false, TASK, false],
    [true, true, FILE, true],
    [true, true, TASK, true],
    [true, true, followInput({ type: "task", task: 52 }), true],
    [true, false, followInput({ type: "everyone" }), true],
  ])("chat at work %s, task followed %s, in front %o: %s", (chat, follows, tab, isOurs) => {
    chatWorks = chat;
    if (follows) follow({ type: "task", task: 52 });
    tabs = [tab, BOARD];
    expect(follower()?.id ?? null).toBe(isOurs ? "factory" : null);
  });

  it("is the chat in a project without a factory", () => {
    useFactory.setState({ factory: null });
    expect(follower()).toBeNull();
  });
});

describe("the Follow switch", () => {
  const done = () => cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
  const current = () =>
    factoryFollower
      .choices()
      .filter((c) => c.current)
      .map((c) => c.id);

  it("follows the Lead, whatever is in front, and stops", async () => {
    tabs = [TASK, BOARD];
    expect(factoryFollower.toggled()).toBe(false);
    factoryFollower.toggle();
    await settled();
    expect(target()).toEqual({ type: "lead" });
    expect(factoryFollower.toggled()).toBe(true);
    expect(inFront()).toBe(FOLLOW_KIND);
    factoryFollower.toggle();
    await settled();
    expect(target()).toBeNull();
    expect(inFront()).toBe("factory.task");
    expect(tabs.map((t) => t.kind)).not.toContain(FOLLOW_KIND);
  });

  it("offers the Lead, each task somebody works on, and everyone", () => {
    expect(factoryFollower.choices().map((c) => [c.id, c.label, c.action])).toEqual([
      ["lead", "Lead", "Follow the Lead"],
      ["task:52", "Builder 5, ORD-733", "Follow ORD-733"],
      ["task:49", "Builder 1, #49", "Follow #49"],
      ["everyone", "Everyone", "Follow Everyone"],
    ]);
    expect(current()).toEqual(["lead"]);
  });

  it("follows the one chosen last again, and the Lead once that is done", async () => {
    factoryFollower
      .choices()
      .find((c) => c.id === "task:52")!
      .follow();
    await settled();
    expect(target()).toEqual({ type: "task", task: 52 });
    factoryFollower.toggle();
    await settled();
    expect(current()).toEqual(["task:52"]);
    factoryFollower.toggle();
    await settled();
    expect(target()).toEqual({ type: "task", task: 52 });
    factoryFollower.toggle();
    await settled();
    useFactory.setState({ factory: factory({ cards: done() }) });
    expect(current()).toEqual(["lead"]);
  });

  it("has nobody to follow while the factory is paused, or runs in another tool", () => {
    expect(factoryFollower.works()).toBe(true);
    useFactory.setState({ factory: factory({ paused: true }) });
    expect(factoryFollower.works()).toBe(false);
    useFactory.setState({ factory: factory({ external: "inspect" } as never) });
    expect(factoryFollower.works()).toBe(false);
    expect(factoryFollower.choices()).toEqual([]);
  });

  it("goes without a word, with its tab, when a session is followed", async () => {
    factoryFollower.toggle();
    await settled();
    factoryFollower.leave();
    await settled();
    expect(target()).toBeNull();
    expect(notify).not.toHaveBeenCalled();
    expect(closeInput).toHaveBeenCalledWith(FOLLOW_KIND);
  });

  it("takes over from a session with the Lead, and opens nothing", () => {
    factoryFollower.takeOver();
    expect(target()).toEqual({ type: "lead" });
    expect(openInput).not.toHaveBeenCalled();
  });

  it("stops the window's own agent being followed", async () => {
    const leaves = vi.fn();
    disposers.push(provideWindowFollow(() => true, leaves));
    factoryFollower.toggle();
    await settled();
    expect(leaves).toHaveBeenCalled();
  });
});

describe("back to one's own work", () => {
  it("goes to the tab before, and what is followed stays", async () => {
    tabs = [TASK, BOARD];
    await openFollow({ type: "lead" });
    await backToWork();
    expect(inFront()).toBe("factory.task");
    expect(target()).toEqual({ type: "lead" });
  });

  it("goes to the board when no other tab is open", async () => {
    const run = vi.fn();
    disposers.push(registerActions([{ id: "factory.board.open", title: "Work", run }]));
    tabs = [followInput({ type: "everyone" })];
    await backToWork();
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("a step back and on", () => {
  beforeEach(() => {
    follow({ type: "task", task: 52 });
    tellSteps(5);
  });

  it("opens the look from the person's own tab, and leaves the tab", () => {
    follower()!.turn(-1);
    expect(useFollow.getState()).toMatchObject({ look: true, at: 4 });
    expect(inFront()).toBe("file");
    follower()!.turn(1);
    expect(useFollow.getState()).toMatchObject({ at: null, shown: 5 });
  });

  it("goes from the newest step when the look is open, wherever the tab was left", () => {
    showStep(1);
    useFollow.setState({ look: true });
    follower()!.turn(-1);
    expect(useFollow.getState().at).toBe(4);
  });

  it("has no look in the tab", () => {
    tabs = [followInput({ type: "task", task: 52 })];
    follower()!.turn(-1);
    expect(useFollow.getState()).toMatchObject({ look: false, at: 4 });
  });
});

describe("stopping at the next step", () => {
  const pause = () => follower()!.pause;

  it("stops who has the followed task, and names them", async () => {
    follow({ type: "task", task: 52 });
    tellSteps(2);
    expect(pause().enabled()).toBe(true);
    pause().run();
    await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    expect(host.act).toHaveBeenCalledExactlyOnceWith({ type: "holdMember", member: "Builder-5", hold: true });
    expect(notify.mock.calls[0]![0]).toMatchObject({ title: "Builder 5 stops at its next step on ORD-733." });
  });

  it("hands back who is held", async () => {
    useFactory.setState({ factory: factory({ members: [lead, { ...builder, state: "paused" }, other] }) });
    follow({ type: "task", task: 52 });
    expect(pause().toggled()).toBe(true);
    pause().run();
    await vi.waitFor(() => expect(host.act).toHaveBeenCalled());
    expect(host.act).toHaveBeenCalledWith({ type: "holdMember", member: "Builder-5", hold: false });
  });

  it("does nothing when the followed task has nobody who can stop, also while the chat works", () => {
    chatWorks = true;
    const committer = member("committer", null, { state: "working", task: 52 });
    const asks = decision("d", "Which?", 1, { task: 52 });
    for (const over of [
      { members: [lead, committer, other] },
      { paused: true },
      { members: [lead, other], decisions: [asks] },
    ]) {
      useFactory.setState({ factory: factory(over) });
      follow({ type: "task", task: 52 });
      expect(pause().enabled()).toBe(false);
      pause().run();
    }
    follow({ type: "lead" });
    expect(pause().enabled()).toBe(false);
    follow({ type: "everyone" });
    expect(pause().enabled()).toBe(false);
    expect(host.act).not.toHaveBeenCalled();
  });
});

describe("the actions", () => {
  it.each([
    [{ task: 52 }, { type: "task", task: 52 }],
    [{ lead: true }, { type: "lead" }],
    [{ everyone: true }, { type: "everyone" }],
    [undefined, { type: "everyone" }],
  ])("follow %o", async (arg, wanted) => {
    await executeAction("factory.follow.open", arg);
    expect(target()).toEqual(wanted);
    expect(openInput).toHaveBeenCalledWith(followInput(wanted as never), { focus: true, refreshData: true });
  });

  it("lead to nobody on a task that is planned, done or gone, and to the sub-tasks of a parent", async () => {
    const done = cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
    const parent = {
      ...card(57, { state: "building" }),
      parts: { total: 3, done: 0, building: 0 },
    };
    useFactory.setState({ factory: factory({ cards: [...done, parent] }) });
    // oxlint-disable-next-line no-await-in-loop -- each asks the same window, one after the other
    for (const task of [47, 52, 999]) expect(await executeAction("factory.follow.open", { task })).toBe(false);
    expect(target()).toBeNull();
    await executeAction("factory.follow.open", { task: 57 });
    expect(target()).toEqual({ type: "everyone", partsOf: 57 });
  });

  it("start from what is in front when nobody is named", async () => {
    tabs = [TASK, BOARD];
    await executeAction("factory.follow.open");
    expect(target()).toEqual({ type: "task", task: 52 });
  });

  it("go on with the Lead when the followed task gets done", async () => {
    await executeAction("factory.follow.open", { task: 52 });
    const done = cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
    useFactory.setState({ factory: factory({ cards: done }) });
    openInput.mockClear();
    expect(target()).toEqual({ type: "lead" });
    await showFollow();
    expect(openInput).toHaveBeenCalledWith(followInput({ type: "lead" }), expect.anything());
  });

  it("open at a step, and at a moment", async () => {
    await executeAction("factory.follow.open", { task: 52, step: 2 });
    tellSteps(5);
    expect(useFollow.getState().at).toBe(2);
    await executeAction("factory.follow.open", { task: 52, atMs: 3_500 });
    expect(useFollow.getState().at).toBe(4);
  });

  it("stop, go back and close the tab, with an Undo that opens nothing", async () => {
    await executeAction("factory.follow.open", { task: 52 });
    await executeAction("factory.follow.stop");
    expect(target()).toBeNull();
    expect(tabs.map((t) => t.kind)).toEqual(["file", "factory.board"]);
    notify.mock.calls[0]![0].actions[0].run();
    expect(target()).toEqual({ type: "task", task: 52 });
    expect(inFront()).toBe("file");
  });

  it("are offered for each task somebody is on, by its name, until it is done", () => {
    expect(getAction("factory.follow.task:52")).toMatchObject({
      title: "Follow ORD-733",
      keywords: expect.arrayContaining(["Refuse orders"]),
    });
    expect(getAction("factory.follow.task:49")?.title).toBe("Follow #49");
    expect(getAction("factory.follow.task:47")).toBeUndefined();
    const done = cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
    useFactory.setState({ factory: factory({ cards: done }) });
    expect(getAction("factory.follow.task:52")).toBeUndefined();
    expect(getAction("factory.follow.task:49")).toBeDefined();
  });
});
