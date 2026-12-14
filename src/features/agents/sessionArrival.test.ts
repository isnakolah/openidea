import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { worksElsewhere } from "./sessionArrival";

const windows = vi.hoisted(() => ({ own: true }));

vi.mock("@/workbench/switchCheckout", () => ({
  checkoutsHaveWindows: () => windows.own,
  isOpenHere: (p: string) => useProject.getState().project?.root === p,
}));

const MAIN = "/r/app";
const WORKTREE = "/r/app.worktrees/fix";

function show(root: string, repositoryRoot?: string) {
  useProject.setState({ project: { root, repositoryRoot } as unknown as ProjectInfo });
}

afterEach(() => {
  windows.own = true;
  useProject.setState({ project: null });
});

describe("where a session's changes happen", () => {
  it("is another checkout for a session in a worktree the window does not show", () => {
    show(MAIN);
    expect(worksElsewhere({ cwd: WORKTREE, isolation: "worktree" })).toBe(true);
    expect(worksElsewhere({ cwd: MAIN, isolation: "local" })).toBe(false);
    expect(worksElsewhere({ cwd: `${MAIN}/services/api`, isolation: "local" })).toBe(false);
  });

  it("is the project's own checkout for its sessions, seen from a worktree's window", () => {
    show(WORKTREE, MAIN);
    expect(worksElsewhere({ cwd: WORKTREE, isolation: "worktree" })).toBe(false);
    expect(worksElsewhere({ cwd: MAIN, isolation: "local" })).toBe(true);
    expect(worksElsewhere({ cwd: `${MAIN}/services/api`, isolation: "local" })).toBe(true);
    expect(worksElsewhere({ cwd: "/r/app.worktrees/other", isolation: "worktree" })).toBe(true);
  });

  it("is here for a worktree kept inside the checkout the window shows", () => {
    const nested = `${MAIN}/.claude/worktrees/fix`;
    show(nested, MAIN);
    expect(worksElsewhere({ cwd: `${nested}/src`, isolation: "local" })).toBe(false);
    expect(worksElsewhere({ cwd: `${MAIN}/src`, isolation: "local" })).toBe(true);
  });

  it("is never elsewhere for a session outside the project, or where checkouts share the window", () => {
    show(MAIN);
    expect(worksElsewhere({ cwd: "/other/project", isolation: "local" })).toBe(false);
    show(WORKTREE, MAIN);
    expect(worksElsewhere({ cwd: "/other/project", isolation: "local" })).toBe(false);
    windows.own = false;
    expect(worksElsewhere({ cwd: MAIN, isolation: "local" })).toBe(false);
    expect(worksElsewhere({ cwd: "/r/app.worktrees/other", isolation: "worktree" })).toBe(false);
  });
});
