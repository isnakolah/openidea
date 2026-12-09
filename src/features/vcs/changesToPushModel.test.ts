import { describe, expect, it } from "vitest";
import type { ChangedFile } from "@/bindings";
import { changesToPushInput, groupByFolder, pushDiffData, shortDir } from "./changesToPushModel";

const f = (path: string, kind: ChangedFile["kind"] = "modified", oldPath: string | null = null): ChangedFile => ({
  path,
  kind,
  oldPath,
});

describe("Changes to push", () => {
  it("groups files by folder in path order", () => {
    const groups = groupByFolder([f("src/b/Z.cs"), f("README.md"), f("src/a/B.cs"), f("src/a/A.cs")]);
    expect(groups.map((g) => [g.dir, g.files.map((x) => x.path)])).toEqual([
      ["", ["README.md"]],
      ["src/a", ["src/a/A.cs", "src/a/B.cs"]],
      ["src/b", ["src/b/Z.cs"]],
    ]);
  });

  it("diffs the merge base against the working file", () => {
    const modified = pushDiffData("/r", "abc", "origin/main", f("src/A.cs"));
    expect(modified.path).toBe("/r/src/A.cs");
    expect(modified.left).toEqual({ type: "rev", rev: "abc", path: undefined, label: "origin/main" });
    expect(modified.right).toEqual({ type: "worktree" });
    expect(pushDiffData("/r", "abc", "origin/main", f("n.cs", "added")).left).toMatchObject({ absent: true });
    expect(pushDiffData("/r", "abc", "origin/main", f("d.cs", "deleted")).right).toMatchObject({ absent: true });
    expect(pushDiffData("/r/", "abc", "o", f("new.cs", "renamed", "old.cs")).left).toMatchObject({ path: "/r/old.cs" });
  });

  it("keys the editor by repository and shortens folders", () => {
    expect(changesToPushInput({ root: "/r" }).key).toBe("vcs.changesToPush:/r");
    expect(shortDir("a/b/c/d")).toBe("…/c/d");
    expect(shortDir("a/b")).toBe("a/b");
  });
});
