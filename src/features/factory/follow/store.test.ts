import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IpcError, type ProjectInfo, type TaskCard } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { provideNotificationService } from "@/workbench/contributions";
import { card, tableForTwo } from "../sample/table";
import { startFactoryStore, useFactory } from "../store";
import { isBehind, newSteps } from "./model";
import {
  catchUp,
  enterFollow,
  follow,
  hold,
  isOn,
  leaveFollow,
  loadEarlier,
  setLook,
  showMoment,
  showStep,
  startFollowStore,
  stopFollowing,
  turn,
  useFollow,
  whomToFollow,
} from "./store";
import { body, running, step } from "./testing";
import type { FollowEvent, FollowTarget, StepPage, WorkStep } from "./types";

interface Call {
  target: FollowTarget;
  request: number;
  tell: (event: FollowEvent) => void;
  end: () => void;
  fail: (e: unknown) => void;
}
const calls: Call[] = [];
const client = vi.hoisted(() => ({
  follow: vi.fn(),
  cancel: vi.fn(),
  steps: vi.fn(),
  step: vi.fn(),
  picture: vi.fn(),
}));
vi.mock("./client", async (real) => ({
  ...(await real<typeof import("./client")>()),
  followClient: () => client,
}));
const factoryHost = vi.hoisted(() => ({ snapshot: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => factoryHost }));

const ROOT = "/work/orders";
const KEY = `openidea.factory.follow:${ROOT}`;
const cards = [card(52, { state: "building", people: ["Builder-5"] }), card(49, { state: "building" })];
const factory = (over: readonly TaskCard[] = cards) => tableForTwo({ cards: [...over], setAside: [] });
const open = (root: string) => useProject.setState({ project: { root, name: "orders" } as ProjectInfo });

const page = (steps: WorkStep[], over: Partial<StepPage> = {}): StepPage => ({
  steps,
  total: steps.length,
  more: false,
  ...over,
});
const upTo = (n: number) => Array.from({ length: n }, (_, i) => step(i + 1));
const last = () => calls.at(-1)!;
const tellSteps = (steps: WorkStep[], over?: Partial<StepPage>) =>
  last().tell({ type: "steps", page: page(steps, over), body: body("newest") });
const tellStep = (one: WorkStep) => last().tell({ type: "step", step: one });
const state = useFollow.getState;
const settled = () => vi.advanceTimersByTimeAsync(0);
const notify = vi.fn();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000_000);
  localStorage.clear();
  calls.length = 0;
  notify.mockClear();
  for (const fn of Object.values(client)) fn.mockReset();
  client.follow.mockImplementation(
    (target: FollowTarget, request: number, tell: Call["tell"]) =>
      new Promise<void>((end, fail) => calls.push({ target, request, tell, end, fail })),
  );
  client.step.mockImplementation(async (_: number, id: number) => body(`body ${id}`));
  provideNotificationService({ notify } as never);
  useRemote.setState({ lost: null });
  open(ROOT);
  useFactory.setState({ factory: factory() });
  stop = startFollowStore();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const live = (n = 3) => {
  follow({ type: "task", task: 52 });
  tellSteps(upTo(n));
};

describe("Live", () => {
  it("begins at the newest step, which is seen", () => {
    live();
    expect(state()).toMatchObject({ at: null, shown: 3, seen: 3, total: 3, lost: null });
    expect(state().bodies.get(3)?.output).toBe("newest");
  });

  it("shows the newest of several steps after 1.8 s, and has all in the list", () => {
    live();
    for (const id of [4, 5, 6, 7, 8]) {
      vi.advanceTimersByTime(200);
      tellStep(step(id));
    }
    expect(state().shown).toBe(3);
    vi.advanceTimersByTime(800);
    expect(state()).toMatchObject({ shown: 8, seen: 8, total: 8 });
    expect(state().steps).toHaveLength(8);
  });

  it("replaces a step by its id and leaves other tasks' steps out", () => {
    live();
    tellStep(step(3, { added: 9 }));
    tellStep(step(4, { task: 49 }));
    expect(state().steps.map((s) => [s.id, s.added])).toEqual([
      [1, null],
      [2, null],
      [3, 9],
    ]);
  });
});

describe("holding", () => {
  it("counts what comes, and catches up", () => {
    live();
    hold();
    expect(isBehind(state())).toBe(false);
    tellStep(step(4));
    vi.advanceTimersByTime(10_000);
    expect(state()).toMatchObject({ at: 3, shown: 3, seen: 3 });
    expect(isBehind(state())).toBe(true);
    catchUp();
    expect(state()).toMatchObject({ at: null, shown: 4, seen: 4 });
  });

  it("does not count a step that is written again as new", () => {
    live();
    hold();
    tellStep(step(3, { joined: 2 }));
    tellStep(step(2, { say: "Late words" }));
    expect(state()).toMatchObject({ at: 3, seen: 3, total: 3 });
    expect(state().steps.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(isBehind(state())).toBe(false);
    expect(newSteps(state())).toEqual([]);
  });

  it("turns to both ends and stays there; the newest is Live", async () => {
    live();
    turn(1);
    expect(state()).toMatchObject({ at: null, shown: 3 });
    turn(-1);
    expect(state()).toMatchObject({ at: 2, seen: 3 });
    turn(-1);
    turn(-1);
    await settled();
    expect(state().at).toBe(1);
    turn(1);
    turn(1);
    expect(state().at).toBeNull();
  });

  it("goes on back into the steps that were not loaded", async () => {
    follow({ type: "task", task: 52 });
    tellSteps([step(3), step(4)], { more: true, total: 4 });
    client.steps.mockResolvedValue(page([step(1), step(2)], { total: 4 }));
    turn(-1);
    turn(-1);
    await settled();
    expect(client.steps).toHaveBeenCalledWith(52, 3, expect.any(Number));
    expect(state()).toMatchObject({ at: 2, more: false });
    expect(state().steps.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(await loadEarlier()).toBe(false);
  });

  it("goes to the step or the moment that was asked for before the steps were there", () => {
    follow({ type: "task", task: 52 });
    showStep(2);
    tellSteps(upTo(4));
    expect(state()).toMatchObject({ at: 2, shown: 2 });
    showMoment(2_500);
    expect(state().at).toBe(3);
  });
});

describe("bodies", () => {
  it("asks once, and again when the step has ended since", async () => {
    follow({ type: "task", task: 52 });
    last().tell({ type: "steps", page: page([step(1, running)]), body: null });
    await settled();
    tellStep(step(1, { ...running, added: 2 }));
    await settled();
    expect(client.step).toHaveBeenCalledTimes(1);
    tellStep(step(1));
    await settled();
    tellStep(step(1));
    await settled();
    expect(client.step).toHaveBeenCalledTimes(2);
    expect(state().bodies.get(1)?.output).toBe("body 1");
  });

  it("takes the texts of a step that were held back, and its body with them", async () => {
    const held = step(1, { object: null, hidden: true, body: "none", texts: "waiting" });
    follow({ type: "task", task: 52 });
    last().tell({ type: "steps", page: page([held]), body: null });
    await settled();
    expect(client.step).not.toHaveBeenCalled();
    tellStep(step(1, { say: "The hours belong here." }));
    await settled();
    expect(state()).toMatchObject({ shown: 1, seen: 1, total: 1 });
    expect(state().steps).toEqual([step(1, { say: "The hours belong here." })]);
    expect(state().bodies.get(1)?.output).toBe("body 1");
  });

  it("asks again when one more edit was joined into a step that was over", async () => {
    live(1);
    tellStep(step(1, { joined: 2, endedMs: 9_000 }));
    await settled();
    expect(client.step).toHaveBeenCalledTimes(1);
    expect(state().bodies.get(1)?.output).toBe("body 1");
  });

  it("asks for none that is not kept", async () => {
    follow({ type: "task", task: 52 });
    last().tell({ type: "steps", page: page([step(1, { body: "dropped" })]), body: null });
    await settled();
    expect(client.step).not.toHaveBeenCalled();
  });

  it("keeps twenty and drops the oldest", async () => {
    live(22);
    for (let id = 1; id <= 20; id++) showStep(id);
    await settled();
    expect(state().bodies.size).toBe(20);
    expect(state().bodies.has(22)).toBe(false);
    expect(state().bodies.has(20)).toBe(true);
  });

  it("takes the body of a running step from the stream", () => {
    live();
    last().tell({ type: "body", task: 52, step: 3, body: body("more") });
    last().tell({ type: "body", task: 49, step: 3, body: body("not ours") });
    expect(state().bodies.get(3)?.output).toBe("more");
  });
});

describe("the stream", () => {
  it("starts again after it ended, and replaces what is known", async () => {
    live();
    last().end();
    await settled();
    expect(state()).toMatchObject({ lost: "reconnecting", shown: 3 });
    vi.advanceTimersByTime(1_000);
    expect(calls).toHaveLength(2);
    tellSteps([step(5), step(6)], { total: 6, more: true });
    expect(state()).toMatchObject({ lost: null, shown: 6, total: 6 });
    expect(state().steps.map((s) => s.id)).toEqual([5, 6]);
  });

  it("stays at the held step over a gap", async () => {
    live(4);
    showStep(2);
    client.steps.mockResolvedValue(page(upTo(4)));
    tellSteps([step(5), step(6)], { total: 6, more: true });
    await settled();
    expect(state()).toMatchObject({ at: 2, shown: 2, seen: 4 });
    expect(state().steps).toHaveLength(6);
  });

  it("waits for a lost connection instead of asking", () => {
    live();
    useRemote.setState({ lost: "atlas" });
    expect(state().lost).toBe("reconnecting");
    vi.advanceTimersByTime(60_000);
    expect(calls).toHaveLength(1);
    useRemote.setState({ lost: null, session: {} as never });
    expect(calls).toHaveLength(2);
  });

  it("says that an older host has to be updated, and does not ask again", async () => {
    follow({ type: "task", task: 52 });
    const message = "command factory_follow is not available remotely";
    last().fail(new IpcError({ kind: "protocol", message, data: null } as never));
    await settled();
    expect(state().lost).toBe("The host has to be updated before its steps can be followed.");
    useFactory.setState({ factory: factory() });
    vi.advanceTimersByTime(60_000);
    expect(calls).toHaveLength(1);
  });

  it("does not hear a connection that was left", () => {
    live();
    const old = last();
    follow({ type: "task", task: 49 });
    expect(client.cancel).toHaveBeenCalledWith(old.request);
    old.tell({ type: "step", step: step(4) });
    expect(state()).toMatchObject({ target: { type: "task", task: 49 }, steps: [] });
  });
});

describe("what is followed", () => {
  it("stays when the task goes on to the next member", () => {
    live();
    tellStep(step(4, { member: "Committer", role: "committer" }));
    vi.advanceTimersByTime(2_000);
    expect(state()).toMatchObject({ target: { type: "task", task: 52 }, shown: 4 });
  });

  it("goes on where it is when it is followed again", () => {
    live();
    showStep(1);
    follow({ type: "task", task: 52 });
    expect(calls).toHaveLength(1);
    expect(state().at).toBe(1);
  });

  it("hears of everyone", () => {
    follow({ type: "everyone" });
    last().tell({ type: "now", steps: [step(1), step(1, { task: 49 })] });
    expect(state().now).toHaveLength(2);
    hold();
    expect(state().at).toBeNull();
  });

  it("is everyone, the parts on top, for a task with parts", () => {
    const parent = { ...card(57, { state: "building" }), parts: { total: 3, done: 0, building: 1 } };
    useFactory.setState({ factory: factory([...cards, parent]) });
    follow({ type: "task", task: 57 });
    expect(state().target).toEqual({ type: "everyone", partsOf: 57 });
    expect(last().target).toEqual({ type: "everyone" });
  });

  it("ends with a word and an Undo, which goes back to the same step", () => {
    live();
    showStep(2);
    const { request } = last();
    stopFollowing();
    expect(state().target).toBeNull();
    expect(client.cancel).toHaveBeenCalledWith(request);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ target: { type: "task", task: 52 } });
    expect(isOn()).toBe(false);
    const [{ title, actions }] = notify.mock.calls[0]!;
    expect(title).toBe("You no longer follow #52. The work goes on.");
    actions[0].run();
    tellSteps(upTo(5));
    expect(state()).toMatchObject({ target: { type: "task", task: 52 }, at: 2, seen: 3 });
  });

  it("goes on with the Lead, without a word, when the task is gone", () => {
    live();
    useFactory.setState({ factory: factory([cards[1]!]) });
    expect(state().target).toEqual({ type: "lead" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("stays while the factory is turned off", () => {
    live();
    useFactory.setState({ factory: null });
    expect(state().target).toEqual({ type: "task", task: 52 });
  });

  const finished = () => useFactory.setState({ factory: factory([{ ...cards[0]!, state: "done" }, cards[1]!]) });

  it("is the Lead again when the task is done", () => {
    live();
    enterFollow();
    leaveFollow();
    finished();
    expect(state().target).toEqual({ type: "lead" });
    expect(whomToFollow()).toEqual({ type: "lead" });
    expect(isOn()).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it("stays in front of whoever looks at it, and goes on with the Lead when they leave", () => {
    live();
    enterFollow();
    finished();
    expect(state().target).toEqual({ type: "task", task: 52 });
    leaveFollow();
    expect(state().target).toEqual({ type: "lead" });
    follow({ type: "task", task: 49 });
    setLook(true);
    useFactory.setState({ factory: factory([{ ...cards[1]!, state: "done" }]) });
    expect(state().target).toEqual({ type: "task", task: 49 });
    setLook(false);
    expect(state().target).toEqual({ type: "lead" });
  });

  it("looks back at a task that is done without switching anything", () => {
    finished();
    follow({ type: "task", task: 52 });
    enterFollow();
    expect(isOn()).toBe(false);
    leaveFollow();
    expect(state().target).toBeNull();
    follow({ type: "task", task: 49 });
    follow({ type: "task", task: 52 });
    enterFollow();
    expect(isOn()).toBe(true);
    leaveFollow();
    expect(state().target).toEqual({ type: "task", task: 49 });
  });
});

describe("over a reload", () => {
  it("follows nobody, and keeps who was chosen", () => {
    live();
    stop();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      target: { type: "task", task: 52 },
      seen: 3,
      atMs: expect.any(Number),
    });
    calls.length = 0;
    stop = startFollowStore();
    expect(state().target).toBeNull();
    expect(isOn()).toBe(false);
    expect(calls).toHaveLength(0);
    expect(whomToFollow()).toEqual({ type: "task", task: 52 });
  });

  it("does not trip over something else in the storage", () => {
    stop();
    for (const kept of ["{", "null", "5", '{"target":{"type":"task"}}']) {
      localStorage.setItem(KEY, kept);
      startFollowStore()();
    }
    expect(calls).toHaveLength(0);
    stop = startFollowStore();
  });
});

it("clears everything with the project, and comes back with it", () => {
  factoryHost.snapshot.mockReturnValue(new Promise(() => {}));
  const stopFactory = startFactoryStore();
  live();
  open("/work/payments");
  expect(state()).toMatchObject({ target: null, steps: [], shown: null });
  useFactory.setState({ factory: factory() });
  expect(state().target).toBeNull();
  open(ROOT);
  useFactory.setState({ factory: factory() });
  expect(state().target).toEqual({ type: "task", task: 52 });
  // Behind, at the step that was seen.
  tellSteps(upTo(6));
  expect(state()).toMatchObject({ at: 3, shown: 3, seen: 3 });
  expect(isBehind(state())).toBe(true);
  stopFactory();
});
