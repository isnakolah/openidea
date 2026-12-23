import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { builder1 } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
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
});

it("says over a file of a task's worktree whose it is, and leads into the worktree and back", () => {
  const run = vi.fn();
  const dispose = registerActions(
    ["factory.task.worktree", "factory.task.open"].map((id) => ({ id, title: id, run: ({ arg }) => run(id, arg) })),
  );
  render(<Shown path={FILE} />);
  expect(screen.getByRole("note")).toHaveTextContent("fix/CRT-733the worktree of #52");
  fireEvent.click(screen.getByRole("button", { name: "Edit There" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to #52" }));
  expect(run.mock.calls).toEqual([
    ["factory.task.worktree", { task: 52 }],
    ["factory.task.open", { task: 52 }],
  ]);
  dispose();
});

it("is not there over the person's own files, nor when the worktree is what is open", () => {
  const { rerender } = render(<Shown path="/app/src/a.ts" />);
  expect(screen.queryByRole("note")).toBeNull();
  useProject.setState({ project: { root: TREE } as never });
  rerender(<Shown path={FILE} />);
  expect(screen.queryByRole("note")).toBeNull();
});
