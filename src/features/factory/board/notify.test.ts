import { beforeEach, expect, it, vi } from "vitest";
import { tableForTwo } from "../sample/table";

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
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Moved ABC-1 to Done" }));

  // The next one of the same request replaces it.
  const two = withMoves(move("c1", "ABC-1"), move("c2", "ABC-2"));
  announce(two, one);
  const last = notify.mock.lastCall![0];
  expect(last).toMatchObject({ title: "Moved 2 tickets to Done", body: "ABC-1, ABC-2", key: "factory.moved.m7" });
  announce({ ...two, revision: two.revision + 1 }, two);
  expect(notify).toHaveBeenCalledTimes(2);

  expect(last.actions[0]).toMatchObject({ label: "Undo", undo: true });
  last.actions[0].run();
  await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(2));
  expect(act.mock.calls).toEqual([[{ type: "undoChange", change: "c1" }], [{ type: "undoChange", change: "c2" }]]);
});
