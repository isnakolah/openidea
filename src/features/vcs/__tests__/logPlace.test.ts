/** The Log's folder filters belong to the place that is shown; the others go along. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
  return { ...real, commands: { ...real.commands, vcsLog: () => ok([]), vcsConfigGet: () => ok(null) } };
});

import { emptyFilters, installGitLog, openLogTab, logState, useGitLog } from "../logStore";
import { useVcs } from "../store";

const project = "/dev/orders";
const worktree = "/dev/orders.worktrees/CRT-733";
const show = (shown: boolean) =>
  useVcs.setState({
    place: shown ? { id: "task:52", root: worktree, repo: worktree, own: false, of: project, refused: null } : null,
    repo: shown ? worktree : project,
    roots: [shown ? worktree : project],
  });
const filters = () => useGitLog.getState().filters;
let stop = () => {};

beforeEach(() => {
  localStorage.clear();
  useVcs.setState({ root: project, repo: project, roots: [project], place: null });
  stop = installGitLog();
});

afterEach(() => {
  stop();
  useVcs.setState(useVcs.getInitialState(), true);
});

it("keeps folder filters with the place, and takes text and author along", () => {
  const inProject = { paths: [`${project}/src`], repositories: [project] };
  useGitLog.setState({ filters: { ...emptyFilters(), ...inProject, authors: ["Ida Holm"], text: "hours" } });
  show(true);
  expect(filters()).toMatchObject({ authors: ["Ida Holm"], text: "hours", path: null });
  expect(filters().paths ?? []).toEqual([]);
  expect(filters().repositories ?? []).toEqual([]);

  useGitLog.setState({ filters: { ...filters(), paths: [`${worktree}/api`] } });
  show(false);
  expect(filters()).toMatchObject({ ...inProject, authors: ["Ida Holm"], text: "hours" });
  show(true);
  expect(filters().paths).toEqual([`${worktree}/api`]);
});

it("leaves a tab of one repository as it is", () => {
  const id = openLogTab("history", `${project}/src/hours.ts`);
  const before = logState(id).filters;
  show(true);
  expect(logState(id).filters).toEqual(before);
});
