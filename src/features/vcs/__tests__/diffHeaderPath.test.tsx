import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Text } from "@codemirror/state";

const { probed, openFile } = vi.hoisted(() => ({ probed: vi.fn(), openFile: vi.fn(async () => {}) }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openFile }),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    commands: {
      ...real.commands,
      fsProbe: (path: string) => {
        probed(path);
        return Promise.resolve({ status: "ok", data: { size: 3, binary: false, tooLarge: false } });
      },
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

import { useProject } from "@/platform/project";
import { DiffEditor } from "../DiffEditor";
import { unnamedFilePath } from "../compareData";
import { diffInput, type DiffData } from "../diffInput";

afterEach(() => {
  cleanup();
  useProject.setState(useProject.getInitialState(), true);
});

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

describe("a diff of two revisions of a file in the project", () => {
  const data: DiffData = {
    path: "/p/src/deep/a.ts",
    left: { type: "rev", rev: "1a2b3c4d", label: "main" },
    right: { type: "rev", rev: "5e6f7a8b", label: "fix/late", badge: "worktree" },
    mode: "split",
  };

  it("names the file as the project does where no repository is known", async () => {
    useProject.setState({ project: { root: "/p" } as never });
    render(<DiffEditor input={diffInput(data)} />);
    expect(await screen.findByTitle("main src/deep/a.ts")).toBeInTheDocument();
    expect(screen.getByTitle("fix/late src/deep/a.ts")).toBeInTheDocument();
  });

  it("jumps to the file it is the working copy of", async () => {
    const source = "/p/.worktrees/late/src/deep/a.ts";
    render(<DiffEditor input={diffInput({ ...data, source })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Jump to Source" }));
    expect(probed).toHaveBeenLastCalledWith(source);
    await waitFor(() => expect(openFile).toHaveBeenCalledWith(source, expect.objectContaining({ focus: true })));
  });
});
