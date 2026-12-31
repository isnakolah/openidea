import type { AgentChange, AgentTask } from "@/bindings";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ChangesTabMod from "./ChangesTab";
import { receiveReview, resetReview } from "../review/store";
import { Shelf } from "./Shelf";

function makeTask(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id: "t1",
    title: "Test task",
    provider: "claude",
    cwd: "/repo",
    status: "idle",
    isolation: "local",
    branch: "main",
    base: "main",
    error: null,
    createdMs: 1,
    updatedMs: 1,
    config: [],
    queue: [],
    ...overrides,
  } as AgentTask;
}

const change = {
  path: "/repo/src/App.tsx",
  relPath: "src/App.tsx",
  repo: "/repo",
  kind: "modified",
  added: 2,
  removed: 1,
  oldPath: null,
} as AgentChange;

function openFiles(task: AgentTask) {
  render(<Shelf task={task} entries={[]} changes={[change]} commits={[]} onOpenChanges={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "1 changed file" }));
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Shelf changed files", () => {
  it("accepts and rolls back one file of a worktree task", () => {
    const accept = vi.spyOn(ChangesTabMod, "acceptTaskFile").mockResolvedValue(true);
    const rollback = vi.spyOn(ChangesTabMod, "rollbackTaskFile").mockResolvedValue(true);
    const task = makeTask({ isolation: "worktree" });
    openFiles(task);
    fireEvent.click(screen.getByRole("button", { name: "Accept Changes" }));
    expect(accept).toHaveBeenCalledWith(task, "src/App.tsx");
    fireEvent.click(screen.getByRole("button", { name: "Rollback Changes" }));
    expect(rollback).toHaveBeenCalledWith(task, "src/App.tsx");
  });

  it("offers only Rollback for a task in the local checkout", () => {
    openFiles(makeTask());
    expect(screen.queryByRole("button", { name: "Accept Changes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rollback Changes" })).toBeEnabled();
  });

  it("disables Rollback once the task's starting checkpoint expired", () => {
    openFiles(makeTask({ expiredCheckpoints: { baseline: true } } as Partial<AgentTask>));
    expect(screen.getByRole("button", { name: /File rollback is unavailable/ })).toBeDisabled();
  });
});

describe("Shelf review count", () => {
  const queued = (path: string) => ({
    path,
    revision: 1,
    hunks: 1,
    newFile: false,
    pending: false,
    unconfirmed: false,
  });

  it("counts only this task's files that wait for Keep or Undo", () => {
    receiveReview([queued("/repo/src/App.tsx"), queued("/elsewhere/Other.tsx")]);
    render(<Shelf task={makeTask()} entries={[]} changes={[change]} commits={[]} onOpenChanges={() => {}} />);
    expect(screen.getByRole("button", { name: "1 file to review" })).toBeInTheDocument();
    resetReview();
  });

  it("shows no count while none of the task's files waits", () => {
    receiveReview([queued("/elsewhere/Other.tsx")]);
    render(<Shelf task={makeTask()} entries={[]} changes={[change]} commits={[]} onOpenChanges={() => {}} />);
    expect(screen.queryByRole("button", { name: /to review/ })).toBeNull();
    resetReview();
  });
});
