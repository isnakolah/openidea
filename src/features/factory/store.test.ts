import { beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { provideNotificationService } from "@/workbench/contributions";
import { card, tableForTwo } from "./sample/table";
import { task42 } from "./sample/task42";
import { act, loadTask, refreshFactory, refused, startFactoryStore, useFactory } from "./store";

const client = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("./client", () => ({ factoryClient: () => client }));
const events = vi.hoisted(() => ({ changed: (_: { revision: number; tasks: number[] }) => {} }));
vi.mock("@/platform/ipc", async (real) => ({
  ...(await real<typeof import("@/platform/ipc")>()),
  onIdeEvent: (_: string, on: typeof events.changed) => ((events.changed = on), () => {}),
}));

function later<T>() {
  let give!: (value: T) => void;
  const promise = new Promise<T>((done) => (give = done));
  return { promise, give };
}
const factory = (revision: number) => tableForTwo({ revision });
const detail = (title: string): TaskDetail => {
  const d = task42("10:10");
  return { ...d, card: { ...d.card, title } };
};

beforeEach(() => {
  client.act.mockReset();
  client.snapshot.mockReset();
  client.task.mockReset();
  useFactory.setState({ factory: undefined, unread: null, details: new Map() });
});

it("says that a factory could not be read instead of saying that there is none", async () => {
  client.snapshot.mockRejectedValueOnce(new Error("The host is closing"));
  await refreshFactory();
  expect(useFactory.getState()).toMatchObject({ factory: undefined, unread: "The host is closing" });
  client.snapshot.mockResolvedValue(factory(2));
  await refreshFactory();
  expect(useFactory.getState()).toMatchObject({ factory: { revision: 2 }, unread: null });
  client.snapshot.mockRejectedValueOnce(new Error("Gone"));
  await refreshFactory();
  expect(useFactory.getState().factory?.revision).toBe(2);
});

it("reads once more after a burst of changes, and ends with the newest", async () => {
  const first = later<FactorySnapshot>();
  client.snapshot.mockReturnValueOnce(first.promise).mockResolvedValue(factory(9));
  const all = [refreshFactory(), refreshFactory(), refreshFactory(), refreshFactory()];
  first.give(factory(1));
  await Promise.all(all);
  expect(client.snapshot).toHaveBeenCalledTimes(2);
  expect(useFactory.getState().factory?.revision).toBe(9);
});

it("keeps the newest answer about a task when an older one comes late", async () => {
  const slow = later<TaskDetail>();
  client.task.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(detail("New"));
  const old = loadTask(42);
  await loadTask(42);
  slow.give(detail("Old"));
  await old;
  expect(useFactory.getState().details.get(42)?.card.title).toBe("New");
});

it("reads every open task again when it is not told which ones changed", async () => {
  client.snapshot.mockResolvedValue(factory(1));
  client.task.mockResolvedValue(detail("Read again"));
  const stop = startFactoryStore();
  useFactory.setState({ details: new Map([[42, detail("Stale")]]) });
  events.changed({ revision: 2, tasks: [] });
  await vi.waitFor(() => expect(useFactory.getState().details.get(42)?.card.title).toBe("Read again"));
  stop();
});

it("gives the receipt of a change when its task can't be read afterwards", async () => {
  const notify = vi.fn();
  provideNotificationService({ notify } as never);
  const receipt = { revision: 2, task: 42, message: null, made: null, next: null, repeated: false };
  client.act.mockResolvedValue(receipt);
  client.snapshot.mockResolvedValue(factory(2));
  client.task.mockRejectedValue(new Error("The host is closing"));
  useFactory.setState({ details: new Map([[42, detail("Stale")]]) });
  expect(await act({ type: "recreateWorkspace", task: 42 })).toEqual(receipt);
  expect(client.task).toHaveBeenCalledWith(42);
  expect(notify).not.toHaveBeenCalled();
});

it("says that a change was refused, and gives null", async () => {
  const notify = vi.fn();
  provideNotificationService({ notify } as never);
  client.act.mockRejectedValue(new Error("The factory is paused."));
  expect(await act({ type: "recreateWorkspace", task: 42 })).toBeNull();
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ level: "error", title: "The factory did not take the change" }),
  );
});

it("names the tasks in what was refused", () => {
  const notify = vi.fn();
  provideNotificationService({ notify } as never);
  useFactory.setState({ factory: tableForTwo({ cards: [card(52, { ticket: "CRT-733" }), card(49)] }) });
  refused("The task could not start", new Error("#52 waits for #49."));
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ title: "The task could not start", body: "CRT-733 waits for #49." }),
  );
});

it.each([
  [
    "several sentences of the factory",
    "One check passed. Starts as soon as there is room.",
    "1 项检查已通过。有空位时立即开始。",
  ],
  ["a text of the catalog", "Your review of someone else's pull request", "你对他人拉取请求的审查"],
  ["what nobody translated", "fatal: bad object 9e04c1d7", "fatal: bad object 9e04c1d7"],
])("says why in the person's language: %s", async (_, why, body) => {
  const notify = vi.fn();
  provideNotificationService({ notify } as never);
  await setLocale("zh");
  try {
    refused("Refused", new Error(why));
  } finally {
    await setLocale("en");
  }
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ body }));
});
