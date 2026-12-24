import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdoRemote } from "@/platform/ipc";

const ado = vi.hoisted(() => ({ connect: vi.fn(), forBranch: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    call: (answer: unknown) => answer,
    commands: { ...real.commands, adoConnect: ado.connect, adoPrForBranch: ado.forBranch },
  };
});

import { useVcs, type VcsPlace } from "@/features/vcs/store";
import { provideVcsServices } from "@/features/vcs/services";
import { reloadBranchPr, useBranchPr } from "./branchPr";
import { connect, connectedRoot, currentOrg, useAdoConnection } from "./connection";

const project = "/dev/orders";
const kitchen = "/dev/orders/kitchen";
const worktree = "/dev/orders.worktrees/CRT-733";
const remote = (root: string, org: string): AdoRemote => ({
  root,
  remote: "origin",
  url: `https://ado.example.test/${org}/_git/app`,
  repo: { org, project: "Orders", repo: "app" },
});
const show = (of: string | null, over: Partial<VcsPlace> = {}) =>
  useVcs.setState({
    place: of ? { id: "task:52", root: worktree, repo: worktree, own: false, of, refused: null, ...over } : null,
    repo: of ? worktree : project,
    roots: of ? [worktree] : [project, kitchen],
    elsewhere: { roots: of ? [project, kitchen] : [], status: [], operations: {}, statusLoaded: true },
    heads: { [project]: { head: "main", headCommit: "a" }, [worktree]: { head: "fix/CRT-733", headCommit: "b" } },
  });

beforeEach(() => {
  ado.connect.mockReset().mockResolvedValue({ kind: "ready" });
  ado.forBranch.mockReset().mockResolvedValue(null);
  useAdoConnection.setState({ remotes: [remote(project, "table"), remote(kitchen, "stove")], detected: true });
});

let off: () => void;
beforeEach(() => void (off = provideVcsServices()));
afterEach(() => off());
afterEach(() => useVcs.setState(useVcs.getInitialState(), true));

it("works in the project, and in a worktree of it while that is shown", async () => {
  show(null);
  expect(connectedRoot()).toBe(project);
  show(project);
  expect(connectedRoot()).toBe(worktree);
  expect(currentOrg()).toBe("table");
  await connect();
  expect(ado.connect).toHaveBeenCalledWith(worktree);
  await reloadBranchPr();
  expect(ado.forBranch).toHaveBeenCalledWith(worktree, "fix/CRT-733");
  expect(useBranchPr.getState()).toMatchObject({ root: worktree, branch: "fix/CRT-733" });
  show(null);
  expect(connectedRoot()).toBe(project);
});

it("takes the remote of the repository the shown worktree is of, not the first one", () => {
  show(kitchen);
  expect(connectedRoot()).toBe(worktree);
  expect(currentOrg()).toBe("stove");
});

it("keeps to the project while Git can't work in the shown worktree", () => {
  show(project, { refused: "It does not exist" });
  expect(connectedRoot()).toBe(project);
});
