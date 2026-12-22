import { beforeEach, expect, it, vi } from "vitest";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { tableForTwo } from "./sample/table";
import { task42 } from "./sample/task42";
import { loadTask, refreshFactory, startFactoryStore, useFactory } from "./store";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), task: vi.fn() }));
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
