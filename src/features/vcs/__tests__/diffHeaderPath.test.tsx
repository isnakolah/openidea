import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Text } from "@codemirror/state";

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    commands: {
      ...real.commands,
      fsProbe: () => Promise.resolve({ status: "ok", data: { size: 3, binary: false, tooLarge: false } }),
      vcsFileAt: () => Promise.resolve({ status: "ok", data: "foo\nbar\n" }),
      fsReadText: () => Promise.resolve({ status: "ok", data: "foo\nqux\n" }),
    },
  };
});

vi.mock("@/editor/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/editor/api")>()),
  attachDocument: (path: string) =>
    Promise.resolve({
      path,
      text: () => "foo\nqux\n",
      contents: () => Text.of(["foo", "qux", ""]),
      lineEnding: () => "lf",
      readOnly: false,
      subscribeReadOnly: () => () => {},
      subscribeExternalChanges: () => () => {},
      extension: [],
      context: () => ({ doc: 1, path, language: "plaintext", uiMode: null, readOnly: false }),
      save: () => Promise.resolve(),
      release: () => {},
    }),
}));

import { DiffEditor } from "../DiffEditor";
import { unnamedFilePath } from "../compareData";
import { diffInput, type DiffData } from "../diffInput";

afterEach(cleanup);

const agentDiff = (mode: "unified" | "split"): DiffData => ({
  path: "/p/src/deep/a.ts",
  left: { type: "text", text: "foo\nbar\n", label: "Before Last Turn" },
  right: { type: "file", path: "/p/src/deep/a.ts", label: "Working tree" },
  mode,
});

describe("unnamedFilePath", () => {
  const path = "/p/src/a.ts";
  it("names the file a role-labelled diff shows", () => {
    const data: DiffData = {
      path,
      left: { type: "text", text: "", label: "Before Last Turn" },
      right: { type: "file", path, label: "Working tree" },
    };
    expect(unnamedFilePath(data, "/p")).toBe("src/a.ts");
  });

  it("leaves diffs whose sides already show a path alone", () => {
    const file = { type: "file" as const, path, label: "Now" };
    expect(unnamedFilePath({ path, left: { type: "rev", rev: "HEAD" }, right: file }, "/p")).toBeNull();
    expect(unnamedFilePath({ path, left: { type: "rev", rev: "HEAD" }, right: { type: "worktree" } }, "/p")).toBeNull();
    expect(
      unnamedFilePath({ path, left: { type: "text", text: "", label: "x", labelDetail: "src" }, right: file }, "/p"),
    ).toBeNull();
    expect(
      unnamedFilePath(
        { path, left: { type: "file", path: "/p/b.ts", label: "b.ts" }, right: { type: "worktree" } },
        "/p",
      ),
    ).toBeNull();
    expect(
      unnamedFilePath(
        { path, left: { type: "text", text: "", label: "Before" }, right: { ...file, label: "a.ts" } },
        "/p",
      ),
    ).toBeNull();
  });

  it("leaves text-only diffs (commit, shelf, plugin diffs) alone", () => {
    expect(
      unnamedFilePath(
        { path, left: { type: "text", text: "", label: "abc" }, right: { type: "text", text: "", label: "Staged" } },
        "/p",
      ),
    ).toBeNull();
  });
});

describe("DiffEditor header of a role-labelled diff", () => {
  for (const mode of ["unified", "split"] as const) {
    it(`shows the file's path once in the ${mode} view`, async () => {
      const { container } = render(<DiffEditor input={diffInput(agentDiff(mode))} />);
      await waitFor(() => expect(container.textContent).toContain("Working tree"));
      const names = [...container.querySelectorAll("span")].filter((el) => el.textContent === "a.ts");
      expect(names).toHaveLength(1);
      expect(names[0]!.previousElementSibling?.textContent).toBe("/p/src/deep/");
    });
  }
});
