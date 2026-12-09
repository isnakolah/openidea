import { describe, expect, it } from "vitest";
import type { ChangedFile } from "@/bindings";
import {
  changesToPushInput,
  fileCommits,
  groupByFolder,
  groupByLayer,
  matchesGlob,
  pushDiffData,
  shortDir,
} from "./changesToPushModel";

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

describe("layers and commits of Changes to push", () => {
  const file = (path: string): ChangedFile => ({ path, kind: "modified", oldPath: null });
  const LAYERS = [
    { name: "Domain", paths: ["**/*.Domain/**", "**/Domain/**"] },
    { name: "Tests", paths: ["**/*.Tests/**"] },
  ];

  it("matches globs across folders and within one", () => {
    expect(matchesGlob("src/Api.Domain/Scope.cs", "**/*.Domain/**")).toBe(true);
    expect(matchesGlob("Domain/Scope.cs", "**/Domain/**")).toBe(true);
    expect(matchesGlob("src/MyDomain/Scope.cs", "**/Domain/**")).toBe(false);
    expect(matchesGlob("src/a.ts", "src/*.ts")).toBe(true);
    expect(matchesGlob("src/x/a.ts", "src/*.ts")).toBe(false);
  });

  it("groups files by the first matching layer, in the layers' order, the rest under Other", () => {
    const groups = groupByLayer(
      [file("README.md"), file("src/Api.Tests/T.cs"), file("src/Api.Domain/Tests/X.cs"), file("src/Api.Domain/A.cs")],
      LAYERS,
      "Other",
    );
    expect(groups.map((g) => [g.layer, g.files.map((f) => f.path)])).toEqual([
      ["Domain", ["src/Api.Domain/A.cs", "src/Api.Domain/Tests/X.cs"]],
      ["Tests", ["src/Api.Tests/T.cs"]],
      ["Other", ["README.md"]],
    ]);
  });

  it("finds each file's commit: made, planned, or not committed yet", () => {
    const map = fileCommits(
      "/repo",
      ["a.cs", "b.cs", "c.cs", "d.cs"],
      [
        { subject: "First", files: ["a.cs", "b.cs"] },
        { subject: "Second", files: ["b.cs"] },
      ],
      new Set(["b.cs", "c.cs", "d.cs"]),
      [{ subject: "Planned", files: ["/repo/c.cs"] }],
    );
    expect(map.get("a.cs")).toEqual({ kind: "made", number: 1, subject: "First", changedSince: false });
    expect(map.get("b.cs")).toEqual({ kind: "made", number: 2, subject: "Second", changedSince: true });
    expect(map.get("c.cs")).toEqual({ kind: "planned", number: 3, subject: "Planned", changedSince: false });
    expect(map.get("d.cs")).toEqual({ kind: "uncommitted" });
  });
});
