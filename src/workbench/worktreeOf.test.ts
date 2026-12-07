import { describe, expect, it } from "vitest";
import { worktreeOf } from "./worktreeOf";

describe("worktreeOf", () => {
  const list = [
    { path: "/dev/app", main: true },
    { path: "/dev/app.worktrees/fix-cache", main: false },
  ];

  it("names the repository a linked worktree belongs to", () => {
    expect(worktreeOf("/dev/app.worktrees/fix-cache/", list)).toEqual({ repo: "app", mainPath: "/dev/app" });
  });

  it("is null for the main checkout and for a folder Git doesn't list", () => {
    expect(worktreeOf("/dev/app", list)).toBeNull();
    expect(worktreeOf("/elsewhere", list)).toBeNull();
  });
});
