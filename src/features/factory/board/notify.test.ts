import { beforeEach, expect, it, vi } from "vitest";
import type { WaitingStart } from "@/platform/ipc";
import { busy, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";

const notify = vi.fn();
const expire = vi.fn();
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  notifications: () => ({ notify, expire }),
}));

const factory = tableForTwo();
const question = factory.decisions[0]!;

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  notify.mockClear();
  expire.mockClear();
});

it("tells a question once, also after the window was closed and opened", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, revision: factory.revision + 1 }, factory);
  expect(notify).toHaveBeenCalledTimes(1);

  vi.resetModules();
  const again = await import("./notify");
  again.announce(factory, null);
  expect(notify).toHaveBeenCalledTimes(1);
});

it("tells it again when the question itself changed", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, decisions: [{ ...question, revision: question.revision + 1 }] }, factory);
  expect(notify).toHaveBeenCalledTimes(2);
});

it("takes the notification away once it is answered anywhere", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, decisions: [] }, factory);
  expect(expire).toHaveBeenCalledWith(`factory.decision.${question.id}`);
});

it("says nothing from an old copy", async () => {
  const { announce } = await import("./notify");
  announce({ ...factory, host: { ...factory.host, connected: false } }, null);
  expect(notify).not.toHaveBeenCalled();
});

const move = (id: string, key: string, to = "Done", message = "m7") => ({
  id,
  what: `Moved ${key} from Testing to ${to} in Jira`,
  why: "",
  task: null,
  atMs: 1,
  undoable: true,
  undone: false,
  wouldAsk: null,
  before: null,
  after: null,
  asked: { message, words: "move them to done" },
  ticket: { key, from: "Testing", to },
});
const withMoves = (...moves: ReturnType<typeof move>[]) => ({
  ...factory,
  decisions: [],
  plan: { ...factory.plan, changes: [...factory.plan.changes, ...moves] },
});

it("tells what the Lead moved in Jira for the person, with a way back", async () => {
  const { announce } = await import("./notify");
  const act = vi.spyOn(await import("../store"), "act").mockResolvedValue(null);
  const none = withMoves();
  const one = withMoves(move("c1", "ABC-1"));
  announce(one, null);
  expect(notify).not.toHaveBeenCalled();
  announce(one, none);
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Moved ABC-1 to Done." }));

  // The next one of the same request replaces it.
  const two = withMoves(move("c1", "ABC-1"), move("c2", "ABC-2"));
  announce(two, one);
  const last = notify.mock.lastCall![0];
  expect(last).toMatchObject({ title: "Moved 2 tickets to Done: ABC-1, ABC-2.", key: "factory.moved.m7" });
  announce({ ...two, revision: two.revision + 1 }, two);
  expect(notify).toHaveBeenCalledTimes(2);

  expect(last.actions[0]).toMatchObject({ label: "Undo", undo: true });
  last.actions[0].run();
  await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(2));
  expect(act.mock.calls).toEqual([[{ type: "undoChange", change: "c1" }], [{ type: "undoChange", change: "c2" }]]);
});

it("asks as something to act on, by the name of the task", async () => {
  const { announce } = await import("./notify");
  const cards = factory.cards.map((c) => (c.id === question.task ? { ...c, ticket: "CRT-733" } : c));
  announce({ ...factory, cards }, null);
  const told = notify.mock.lastCall![0];
  expect(told).toMatchObject({ level: "warning", title: `CRT-733 ${question.question}` });
  expect(told.actions).toMatchObject([{ label: "Answer" }]);
});

const start = (over: Partial<WaitingStart> = {}): WaitingStart => ({
  kind: "task",
  task: 47,
  member: null,
  what: null,
  reason: "memory",
  text: "Memory is full: 4 of 4 GB is in use.",
  sinceMs: 1,
  id: null,
  yours: false,
  config: null,
  place: null,
  state: "held",
  ...over,
});
const withQueue = (...queue: WaitingStart[]) => ({ ...factory, decisions: [], usage: { ...factory.usage, queue } });

it("tells once that starts wait at a limit, and takes it back when none does", async () => {
  const { announce } = await import("./notify");
  const run = vi.spyOn(await import("@/platform/actions"), "executeAction").mockResolvedValue(true);
  const free = withQueue();
  const full = withQueue(start(), start({ task: 48 }));
  announce(free, null);
  expect(notify).not.toHaveBeenCalled();

  announce(full, free);
  expect(notify).toHaveBeenCalledTimes(1);
  const told = notify.mock.lastCall![0];
  expect(told).toMatchObject({ level: "warning", key: "factory.limit", title: "Memory is at its limit" });
  expect(told.actions).toMatchObject([{ label: "Open Limits" }]);
  told.actions[0].run();
  expect(run).toHaveBeenCalledWith("factory.manage.open", { section: "limits" });

  // Closed by the person: one more in line does not bring it back.
  const more = withQueue(start(), start({ task: 48 }), start({ task: 49 }));
  announce(more, full);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(expire).not.toHaveBeenCalled();

  announce(free, more);
  expect(expire).toHaveBeenCalledWith("factory.limit");
});

it("says once that starts wait at a limit when they do already as the project opens", async () => {
  vi.useFakeTimers();
  const { startAnnouncing } = await import("./notify");
  const { useFactory } = await import("../store");
  const full = withQueue(start(), start({ task: 48 }));
  useFactory.setState({ factory: full });
  const stop = startAnnouncing();
  try {
    vi.advanceTimersByTime(5000);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.lastCall![0]).toMatchObject({ key: "factory.limit", title: "Memory is at its limit" });
    useFactory.setState({ factory: { ...full, revision: full.revision + 1 } });
    vi.advanceTimersByTime(5000);
    expect(notify).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    vi.useRealTimers();
  }
});

it("names the task of a question once", async () => {
  const { announce } = await import("./notify");
  const cards = factory.cards.map((c) => (c.id === question.task ? { ...c, ticket: "CRT-733" } : c));
  const asked = { ...question, question: `May #${question.task} change the menu?` };
  announce({ ...factory, cards, decisions: [asked] }, null);
  expect(notify.mock.lastCall![0]).toMatchObject({ title: "May CRT-733 change the menu?" });
});

it("keeps the number of a limit notice true while it is shown", async () => {
  const { announce } = await import("./notify");
  const store = await import("@/workbench/notificationStore");
  notify.mockImplementation(store.notify);
  const one = withQueue(start());
  announce(one, withQueue());
  announce({ ...one, revision: one.revision + 1 }, one);
  expect(notify).toHaveBeenCalledTimes(1);
  announce(withQueue(start(), start({ task: 48 })), one);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(store.useNotifications.getState().items.filter((n) => n.key === "factory.limit")).toHaveLength(1);
  notify.mockReset();
});

it("says nothing about a start that is only being looked at", async () => {
  const { announce } = await import("./notify");
  const looking = withQueue(start({ reason: "capacity", state: "looking" }));
  announce(looking, withQueue());
  expect(notify).not.toHaveBeenCalled();
  // The look is over, and a limit does hold it.
  announce(withQueue(start()), looking);
  expect(notify).toHaveBeenCalledTimes(1);
});

it("does not say a limit is reached where its use could not be measured", async () => {
  const { announce } = await import("./notify");
  const text = "The memory use of this project could not be measured, so its limit can't be kept.";
  announce(withQueue(start({ state: "unmeasured", text })), withQueue());
  expect(notify.mock.lastCall![0]).toMatchObject({ level: "warning", key: "factory.limit", title: text });
});

it("has the host's notice of several sentences in the person's language", async () => {
  const { setLocale } = await import("@/platform/i18n");
  const { emitLocalIdeEvent } = await import("@/platform/ipc");
  const { provideNoticeWords } = await import("@/workbench/contributions");
  const store = await import("@/workbench/notificationStore");
  const { worded } = await import("../shared/hostWords");
  await setLocale("zh");
  const offs = [provideNoticeWords(worded), store.installNotifyEvents()];
  try {
    emitLocalIdeEvent({
      type: "notify",
      level: "info",
      title: "Your changes were saved",
      body: "1 uncommitted file in orders.worktrees/CRT-733 is saved to /data/recovered/CRT-733. 2 uncommitted files in orders.worktrees/check-5 are saved to /data/recovered/check-5.",
    });
    expect(store.useNotifications.getState().items[0]).toMatchObject({
      title: "你的更改已保存",
      body: "orders.worktrees/CRT-733 中 1 个未提交的文件已保存到 /data/recovered/CRT-733。orders.worktrees/check-5 中 2 个未提交的文件已保存到 /data/recovered/check-5。",
    });
  } finally {
    offs.forEach((off) => off());
    await setLocale("en");
  }
});

it("leaves a Lead without a model to the host's own notice", async () => {
  const { announce } = await import("./notify");
  const members = factory.members.map((m) => (m.role === "lead" ? { ...m, state: "notAnswering" as const } : m));
  const away = { ...factory, decisions: [], members };
  const trouble = { role: "lead" as const, model: "claude-opus-5-6", instead: null, sinceMs: 1 };
  announce({ ...away, modelTrouble: [trouble] }, null);
  expect(notify).not.toHaveBeenCalled();
  announce({ ...away, modelTrouble: [] }, null);
  expect(notify).toHaveBeenCalledTimes(1);
});

it("leads to the work that goes on beside a question, or without the Lead", async () => {
  const { announce } = await import("./notify");
  const run = vi.spyOn(await import("@/platform/actions"), "executeAction").mockResolvedValue(true);
  const task = 49;
  const cards = [card(task, { state: "building", people: ["Builder-1"] })];
  const members = [
    member("lead", null, { state: "notAnswering" }),
    member("builder", 1, busy(task, "Edits WaitingList.cs", "14:48")),
  ];
  const asking = (id: string, blocks: number[]) => [decision(id, "Add a limit?", 1, { task, blocks })];
  const base = { ...factory, cards, members: members.slice(1), modelTrouble: [] };
  announce({ ...base, decisions: asking("holds", [task]) }, null);
  expect(notify.mock.lastCall![0].actions).toMatchObject([{ label: "Answer" }]);
  announce({ ...base, decisions: asking("open", []) }, null);
  const { actions } = notify.mock.lastCall![0];
  expect(actions).toMatchObject([{ label: "Answer" }, { label: "Follow" }]);
  actions[1].run();
  expect(run).toHaveBeenLastCalledWith("factory.follow.open", { task });

  announce({ ...base, members, decisions: [] }, null);
  const away = notify.mock.lastCall![0];
  expect(away).toMatchObject({ key: "factory.leadAway", actions: [{ label: "Show" }, { label: "Follow" }] });
  away.actions[1].run();
  expect(run).toHaveBeenLastCalledWith("factory.follow.open", { everyone: true });
});

it("tells a question in plain words, without the marks of code", async () => {
  const { announce } = await import("./notify");
  const asks = { ...question, question: "Add `opensAt`?", why: "It adds a field to `POST /orders`." };
  announce({ ...factory, decisions: [asks] }, null);
  const { title, body } = notify.mock.lastCall![0];
  expect(title).toMatch(/Add opensAt\?$/);
  expect(body).toBe("It adds a field to POST /orders.");
});
