import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as paths from "@/platform/choosePath";
import type { TaskCard } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import * as ui from "@/ui";
import * as contributions from "@/workbench/contributions";
import { reposTaskScenes } from "../../sample/scenes/reposTask";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { chooseFor, takeFolder } from "./choose";

const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), repositoryLook: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => host }));
vi.mock("@/ui", async (load) => ({ ...(await load<object>()), showContextMenu: vi.fn() }));

const notify = vi.fn();
const PAYMENTS = { id: "payments", name: "payments" };

beforeEach(() => {
  host.act.mockResolvedValue({ revision: 2, task: null, message: null, made: null, next: null, repeated: false });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

function choose(on: Partial<TaskCard>, label: string) {
  const { factory, tasks } = reposTaskScenes.ReposNew!();
  useFactory.setState({ factory: factory! });
  chooseFor({ ...tasks![58]!.card, ...on }, factory!, document.createElement("button"));
  const items = vi.mocked(ui.showContextMenu).mock.calls[0]![1] as (MenuItem & {
    label?: string;
    checked?: boolean;
    run?: () => void;
  })[];
  items.find((i) => i.label === label)!.run!();
  return items;
}

it("moves the task to the one that is picked, and marks where it is", () => {
  const items = choose({}, "notify");
  expect(items.filter((i) => i.checked).map((i) => i.label)).toEqual(["payments"]);
  expect(host.act).toHaveBeenCalledWith({ type: "setTaskRepository", task: 58, repository: "notify" });
});

it("lets home be chosen again after a repository was ruled out", async () => {
  const hold = { reason: "repository" as const, text: "Choose the repository of CRT-840.", sinceMs: 0 };
  const items = choose({ repository: null, hold }, "orders");
  expect(items.some((i) => i.checked)).toBe(false);
  expect(host.act).toHaveBeenCalledWith({ type: "setTaskRepository", task: 58, repository: "home" });
  await vi.waitFor(() =>
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "CRT-840 is in orders now." })),
  );
});

it("leaves home alone where the task is in it already", () => {
  expect(choose({ repository: null, hold: null }, "orders").filter((i) => i.checked)).toHaveLength(1);
  expect(host.act).not.toHaveBeenCalled();
});

it("takes the person's own folder in place of a clone", async () => {
  vi.spyOn(paths, "choosePath").mockResolvedValue("/work/payments");
  host.repositoryLook.mockResolvedValue({ known: "payments" });
  await takeFolder(PAYMENTS);
  const source = { type: "folder", path: "/work/payments" };
  expect(host.act).toHaveBeenCalledWith({ type: "addRepository", source, name: null });
});

it("adds nothing for a folder of another repository, or when nothing was chosen", async () => {
  const pick = vi.spyOn(paths, "choosePath").mockResolvedValue("/work/notify");
  host.repositoryLook.mockResolvedValue({ known: "notify" });
  await takeFolder(PAYMENTS);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "That is not a folder of payments" }));
  pick.mockResolvedValue(null);
  await takeFolder(PAYMENTS);
  expect(host.act).not.toHaveBeenCalled();
});
