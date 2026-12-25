import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { FactorySnapshot, ProjectInfo, TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideNotificationService } from "@/workbench/contributions";
import { card, tableForTwo } from "./sample/table";
import { task42 } from "./sample/task42";
import {
  act,
  keepByProject,
  loadTask,
  onlyHere,
  onOtherProject,
  refreshFactory,
  refused,
  setDraft,
  startFactoryStore,
  useFactory,
} from "./store";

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

describe("another project in the window", () => {
  const go = (root: string | null, repositoryRoot: string | null = null) =>
    useProject.setState({ project: root === null ? null : ({ root, repositoryRoot } as ProjectInfo) });
  const of = (projectId: string) => tableForTwo({ projectId });
  const now = () => useFactory.getState();
  let stop = () => {};

  /** The window shows orders, with task 12 open and words that are not sent. */
  beforeEach(async () => {
    go("/work/orders");
    client.snapshot.mockResolvedValue(of("orders"));
    client.task.mockResolvedValue(detail("Of orders"));
    stop = startFactoryStore();
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("orders"));
    await loadTask(12);
    useFactory.setState({ selected: 12, openTask: 12, drafts: { "activity:12": "Half a sentence" } });
    return () => {
      stop();
      go(null);
    };
  });

  it("shows nothing of the first one, also while the next is still being read", async () => {
    const slow = later<FactorySnapshot>();
    client.snapshot.mockReturnValue(slow.promise);
    go("/work/payments");
    const empty = { selected: null, openTask: null, drafts: {}, details: new Map() };
    expect(now()).toMatchObject({ ...empty, factory: undefined });
    expect(now().details.size).toBe(0);
    slow.give(of("payments"));
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("payments"));
    expect(now()).toMatchObject(empty);
    expect(now().details.size).toBe(0);
  });

  it("does not take a late answer about a task of the first one for its own", async () => {
    const slow = later<TaskDetail>();
    client.task.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(detail("Of payments"));
    const old = loadTask(12);
    client.snapshot.mockResolvedValue(of("payments"));
    go("/work/payments");
    await loadTask(12);
    slow.give(detail("Late, of orders"));
    await old;
    expect(now().details.get(12)?.card.title).toBe("Of payments");
  });

  it("has the unsent words again when the first one is back, and not those of the other", async () => {
    client.snapshot.mockResolvedValue(of("payments"));
    go("/work/payments");
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("payments"));
    setDraft("activity:12", "For payments");
    client.snapshot.mockResolvedValue(of("orders"));
    go("/work/orders");
    expect(now().drafts).toEqual({});
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("orders"));
    expect(now().drafts).toEqual({ "activity:12": "Half a sentence" });
    expect(now().details.size).toBe(0);
  });

  it("keeps everything in a worktree of the same project, and when only the revision changes", async () => {
    go("/work/orders.worktrees/CRT-733", "/work/orders");
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("orders"));
    client.snapshot.mockResolvedValue({ ...of("orders"), revision: 99 });
    await refreshFactory();
    expect(now()).toMatchObject({ openTask: 12, drafts: { "activity:12": "Half a sentence" } });
    expect(now().factory?.revision).toBe(99);
    expect(now().details.has(12)).toBe(true);
  });

  it("forgets too when another factory answers for the same folder", async () => {
    client.snapshot.mockResolvedValue(of("orders-anew"));
    await refreshFactory();
    expect(now()).toMatchObject({ openTask: null, drafts: {} });
    expect(now().details.size).toBe(0);
  });

  it("tells who keeps something by the number of a task, before the next one is read", async () => {
    const clear = vi.fn();
    const put = vi.fn();
    const off = onOtherProject(clear);
    keepByProject(() => "kept", put);
    const slow = later<FactorySnapshot>();
    client.snapshot.mockReturnValue(slow.promise);
    go("/work/payments");
    expect(clear).toHaveBeenCalledTimes(1);
    expect(put.mock.calls).toEqual([[null]]);
    off();
    slow.give(of("payments"));
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("payments"));
  });

  it("does not run an Undo of the first one in the other, and says so", async () => {
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    const run = vi.fn();
    const undo = onlyHere(run);
    undo();
    expect(run).toHaveBeenCalledTimes(1);
    client.snapshot.mockResolvedValue(of("payments"));
    go("/work/payments");
    await vi.waitFor(() => expect(now().factory?.projectId).toBe("payments"));
    undo();
    expect(run).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "This belongs to another project. Undo it there." }),
    );
  });
});
