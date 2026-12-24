import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return { ...real, call: (answer: unknown) => answer, commands: { ...real.commands, vcsStatus: read } };
});

import {
  readStatusOf,
  selectedRepository,
  shownWorktreeOf,
  useDiffViewer,
  useRepositoryHolding,
  workingRoot,
} from "@/workbench/contributions";
import { provideVcsServices } from "./services";
import { useVcs } from "./store";

const PROJECT = "/dev/orders";
const WORKTREE = "/dev/orders.worktrees/CRT-733";
const showWorktree = () =>
  useVcs.setState((s) => ({
    place: { id: "task:52", root: WORKTREE, repo: WORKTREE, own: false, of: PROJECT, refused: null },
    repo: WORKTREE,
    roots: [WORKTREE],
    elsewhere: { ...s.elsewhere, roots: [PROJECT] },
  }));
const Holding = () => <p>{useRepositoryHolding(`${PROJECT}/shop/.`) ?? "none"}</p>;

let off = () => {};
beforeEach(() => read.mockReset().mockResolvedValue([]));
afterEach(() => {
  act(() => off());
  useVcs.setState(useVcs.getInitialState(), true);
});

it("answers for the project alone while version control is not there", async () => {
  render(<Holding />);
  expect(screen.getByText("none")).toBeInTheDocument();
  expect([selectedRepository(), shownWorktreeOf(), workingRoot(PROJECT)]).toEqual([null, null, PROJECT]);
  expect(useDiffViewer.getState().viewer).toBeNull();
  await readStatusOf(PROJECT);
  expect(read).toHaveBeenCalledExactlyOnceWith();
});

it("follows the repositories, and still knows the project's own while a worktree is shown", () => {
  off = provideVcsServices();
  render(<Holding />);
  expect(screen.getByText("none")).toBeInTheDocument();
  act(() => useVcs.setState({ roots: [PROJECT], repo: PROJECT }));
  expect(screen.getByText(PROJECT)).toBeInTheDocument();
  act(showWorktree);
  expect(screen.getByText(PROJECT)).toBeInTheDocument();
  expect([selectedRepository(), shownWorktreeOf(), workingRoot(PROJECT)]).toEqual([WORKTREE, PROJECT, WORKTREE]);
});
