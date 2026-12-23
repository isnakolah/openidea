import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDocMeta } from "@/editor/core/model/document";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { builder1 } from "../sample/people";
import { setScene } from "../sample/scene";
import { card, tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { useWorktreeBanner, WorktreeBar } from "./WorktreeBar";

const TREE = "/work/CRT-733";
const FILE = `${TREE}/src/OrderService.cs`;

function Shown({ path }: { path: string }) {
  const banner = useWorktreeBanner(path);
  return banner && <WorktreeBar path={path} banner={banner} />;
}

beforeEach(() => {
  const factory = tableForTwo({
    cards: [card(52, { title: "Refuse orders" })],
    members: [{ ...builder1, task: 52, worktree: TREE, branch: "fix/CRT-733" }],
  });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
});
afterEach(() => {
  cleanup();
  useProject.setState({ project: null });
  useDocMeta.setState({}, true);
  setScene(null);
});

it("says over a file of a task's worktree whose it is, and leads into the worktree and back", () => {
  const run = vi.fn();
  const dispose = registerActions(
    ["factory.task.worktree", "factory.task.open"].map((id) => ({ id, title: id, run: ({ arg }) => run(id, arg) })),
  );
  render(<Shown path={FILE} />);
  expect(screen.getByRole("note")).toHaveTextContent(/^fix\/CRT-733the worktree of #52Edit/);
  act(() => useDocMeta.setState({ [FILE]: { readOnly: true } as never }));
  expect(screen.getByRole("note")).toHaveTextContent("the worktree of #52, read only until you choose Edit There");
  fireEvent.click(screen.getByRole("button", { name: "Edit There" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to #52" }));
  expect(run.mock.calls).toEqual([
    ["factory.task.worktree", { task: 52, file: { path: FILE, line: 0, col: 0 } }],
    ["factory.task.open", { task: 52 }],
  ]);
  dispose();
});

it("calls the task by the key of its ticket", () => {
  const { factory } = useFactory.getState();
  const cards = [card(52, { title: "Refuse orders", ticket: "CRT-733" })];
  useFactory.setState({ factory: { ...factory!, cards } });
  render(<Shown path={FILE} />);
  expect(screen.getByRole("note")).toHaveTextContent(/the worktree of CRT-733Edit/);
  expect(screen.getByRole("button", { name: "Back to CRT-733" })).toBeInTheDocument();
});

it("is not there over the person's own files, nor when the worktree is what is open", () => {
  const { rerender } = render(<Shown path="/app/src/a.ts" />);
  expect(screen.queryByRole("note")).toBeNull();
  useProject.setState({ project: { root: TREE } as never });
  rerender(<Shown path={FILE} />);
  expect(screen.queryByRole("note")).toBeNull();
});

it("asks the task when only the folder's name says whose worktree it is", async () => {
  const detail = task42("09:30");
  detail.workspace = { ...detail.workspace, path: "/work/layout", branch: "feature/layout" };
  const base = tableForTwo({ members: [] });
  const place = { place: "worktree" as const, name: "layout", task: 42, member: null, role: null };
  const parts = [{ ...place, cpuCores: 0, memoryGb: 0, diskGb: null }];
  const factory = { ...base, usage: { ...base.usage, parts } };
  setScene({ factory, tasks: { 42: detail } });
  useProject.setState({ project: { root: "/app" } as never });
  act(() => useFactory.setState({ factory }));
  render(<Shown path="/work/layout/src/a.ts" />);
  expect(screen.queryByRole("note")).toBeNull();
  await waitFor(() => expect(screen.getByRole("note")).toHaveTextContent("feature/layoutthe worktree of #42"));
});
