import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FactorySnapshot } from "@/platform/ipc";
import { useRepositoryFolders } from "@/workbench/contributions/repositoryFolders";
import { repository } from "../sample/repositories";
import { tableForTwo } from "../sample/table";
import { HOME, type RepositorySummary, type WithRepositories } from "../shared/repositoryTypes";
import { useFactory } from "../store";
import { startRepositoryFolders } from "./repositoryFolders";

const world = vi.hoisted(() => ({ trees: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<object>()),
  call: async (answer: Promise<unknown>) => answer,
  commands: { vcsWorktrees: world.trees },
}));

const home = repository(HOME, { name: "orders", home: true, root: "/dev/orders" });
const factoryWith = (...repositories: RepositorySummary[]): FactorySnapshot & WithRepositories => ({
  ...tableForTwo({}),
  repositories,
});
const told = () => useRepositoryFolders.getState().folders;

let stop = () => {};
beforeEach(() => {
  world.trees.mockReset().mockImplementation(async (root: string) => [
    { path: `${root}.worktrees/CRT-840`, branch: "CRT-840" },
    { path: root, branch: "main" },
  ]);
});
afterEach(() => {
  stop();
  useFactory.setState(useFactory.getInitialState(), true);
});

it("says nothing without a factory, or with home alone", () => {
  stop = startRepositoryFolders();
  expect(told()).toEqual([]);
  useFactory.setState({ factory: factoryWith(home) });
  useFactory.setState({ factory: tableForTwo({}) });
  expect(told()).toEqual([]);
  expect(world.trees).not.toHaveBeenCalled();
});

it("tells the others that are on this machine, with the branch of the main checkout", async () => {
  useFactory.setState({
    factory: factoryWith(home, repository("payments"), repository("notify", { root: null })),
  });
  stop = startRepositoryFolders();
  const payments = { id: "payments", name: "payments", root: "/dev/payments" };
  expect(told()).toEqual([{ ...payments, branch: null }]);
  await vi.waitFor(() => expect(told()).toEqual([{ ...payments, branch: "main" }]));
});

it("asks Git only where the team may work, and goes on when Git can't say", async () => {
  world.trees.mockRejectedValue(new Error("not a repository"));
  useFactory.setState({ factory: factoryWith(home, repository("payments"), repository("menu", { work: "readOnly" })) });
  stop = startRepositoryFolders();
  await vi.waitFor(() => expect(world.trees).toHaveBeenCalledTimes(1));
  expect(world.trees).toHaveBeenCalledWith("/dev/payments");
  expect(told().map((f) => f.branch)).toEqual([null, null]);
});

it("sees a branch that was switched meanwhile, and leaves nothing behind", async () => {
  useFactory.setState({ factory: factoryWith(home, repository("payments")) });
  stop = startRepositoryFolders();
  await vi.waitFor(() => expect(told()[0]?.branch).toBe("main"));
  world.trees.mockResolvedValue([{ path: "/dev/payments", branch: "release" }]);
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(told()[0]?.branch).toBe("release"));
  stop();
  stop = () => {};
  expect(told()).toEqual([]);
});
