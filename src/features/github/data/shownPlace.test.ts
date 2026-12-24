import { afterEach, beforeEach, expect, it } from "vitest";
import { useVcs } from "@/features/vcs/store";
import { provideVcsServices } from "@/features/vcs/services";
import { connectedRemotes, connectedRoot, resetConnection, useGhRepository, type GHConnection } from "./repository";

const project = "/dev/orders";
const kitchen = "/dev/orders/kitchen";
const worktree = "/dev/orders.worktrees/CRT-733";
const remote = { owner: "table", name: "orders", remote: "origin", url: "https://git.example.test/table/orders" };
const connect = (root: string | null) =>
  useGhRepository.setState({
    connection: {
      coordinates: { owner: "table", name: "orders" },
      repository: {},
      currentUser: {},
      root,
      remotes: [{ ...remote, root }],
    } as unknown as GHConnection,
  });
const show = (of: string | null, refused: string | null = null) =>
  useVcs.setState({
    place: of ? { id: "task:52", root: worktree, repo: worktree, own: false, of, refused } : null,
    repo: of ? worktree : project,
    roots: of ? [worktree] : [project, kitchen],
    elsewhere: { roots: of ? [project, kitchen] : [], status: [], operations: {}, statusLoaded: true },
  });

let off: () => void;
beforeEach(() => void (off = provideVcsServices()));
afterEach(() => {
  off();
  resetConnection();
  useVcs.setState(useVcs.getInitialState(), true);
});

it("runs in the shown worktree of the connected repository, with that repository's remote", () => {
  connect(project);
  show(null);
  expect(connectedRoot()).toBe(project);
  show(project);
  expect(connectedRoot()).toBe(worktree);
  expect(connectedRemotes().map((r) => [r.remote, r.url])).toEqual([["origin", remote.url]]);
  show(null);
  expect(connectedRoot()).toBe(project);
});

it("does the same for the primary repository, which has no name of its own", () => {
  connect(null);
  show(project);
  expect(connectedRoot()).toBe(worktree);
});

it("stays with the connected repository when the worktree is of another one, or can't be used", () => {
  connect(kitchen);
  show(project);
  expect(connectedRoot()).toBe(kitchen);
  connect(project);
  show(project, "It does not exist");
  expect(connectedRoot()).toBe(project);
});
