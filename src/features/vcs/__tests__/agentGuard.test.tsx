/** Each action that takes files or a branch from under an agent asks where it is called. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BranchInfo, FileStatus, ProjectInfo, Worktree } from "@/bindings";

/** Every command answers "ok"; those that change something are watched. */
const host = vi.hoisted(() => {
  const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
  return {
    ok,
    vcsOperation: vi.fn(),
    vcsCheckout: vi.fn(),
    vcsDiscard: vi.fn(),
    vcsStashPush: vi.fn(),
    vcsRemoveWorktree: vi.fn(),
    vcsDeleteBranch: vi.fn(),
    fsDelete: vi.fn(),
    answers: {} as Record<string, unknown>,
  };
});
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  const watched = host as unknown as Record<string, unknown>;
  const commands = new Proxy(real.commands, {
    get: (_all, name: string) =>
      name in watched && name !== "answers" && name !== "ok"
        ? watched[name]
        : () => host.ok(name in host.answers ? host.answers[name] : []),
  });
  return { ...real, isTauri: () => false, commands };
});
vi.mock("@/platform/trash", async (original) => ({
  ...(await original<typeof import("@/platform/trash")>()),
  hostTrash: async () => "trash",
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));

import { useProject } from "@/platform/project";
import { provideAgentsAtWork } from "@/workbench/agentsAtWork";
import { MessagesHost } from "@/workbench/messages";
import { checkoutBranch, deleteBranch } from "../branchOps";
import { deleteFiles, showRollbackDialog, stashSilently } from "../changeOps";
import { VcsDialogHost } from "../dialogs";
import { hunkField, hunksInSelection, rollbackHunks, setHunksEffect } from "../gutter";
import { showResetDialog } from "../operations";
import { useVcs } from "../store";

const project = "/dev/orders";
const worktree = "/dev/orders.worktrees/CRT-733";
const file = `${worktree}/src/hours.ts`;
const edited: FileStatus = {
  path: file,
  relPath: "src/hours.ts",
  staged: null,
  unstaged: "modified",
  renamedFrom: null,
};
const branch: BranchInfo = {
  head: "fix/CRT-733",
  headCommit: "a1b2c3d",
  upstream: null,
  ahead: 0,
  behind: 0,
  operation: null,
};
const tree: Worktree = {
  path: worktree,
  branch: "fix/CRT-733",
  head: "a1b2c3d",
  main: false,
  locked: false,
  prunable: false,
};
const QUESTION = "An Agent Works in This Folder";
let stop = () => {};

beforeEach(() => {
  for (const command of [host.vcsStashPush, host.vcsDiscard, host.vcsRemoveWorktree, host.vcsOperation])
    command.mockReset().mockImplementation(() => host.ok(null));
  host.vcsCheckout.mockReset().mockImplementation(() => host.ok({ kind: "done" }));
  host.vcsDeleteBranch.mockReset().mockImplementation(() => host.ok(null));
  host.fsDelete.mockReset().mockImplementation(() => host.ok(null));
  const shown = { root: worktree, branchRoot: worktree, kind: "git", operation: null, head: branch.head };
  host.answers = {
    vcsRoots: [{ ...shown, headCommit: branch.headCommit }],
    vcsWorktrees: [tree],
    vcsStatus: [edited],
    vcsStatusPaths: [edited],
    vcsBranchInfo: branch,
  };
  useProject.setState({ project: { root: project, name: "orders", isGit: true } as ProjectInfo });
  useVcs.setState({
    available: true,
    root: project,
    repo: worktree,
    roots: [worktree],
    branchRoot: worktree,
    branch,
    heads: { [worktree]: branch },
    status: [edited],
    statusLoaded: true,
  });
  stop = provideAgentsAtWork(() => [{ folder: worktree, name: "Builder 1", task: "CRT-733" }]);
  render(
    <>
      <VcsDialogHost />
      <MessagesHost />
    </>,
  );
});

afterEach(() => {
  stop();
  useVcs.setState(useVcs.getInitialState(), true);
  useProject.setState({ project: null });
});

const press = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

interface Case {
  name: string;
  start: () => Promise<unknown> | void;
  /** What the action asks by itself, before the question. */
  own?: string;
  done: () => ReturnType<typeof vi.fn>;
}
const cases: Case[] = [
  { name: "reset", start: () => showResetDialog(), own: "Reset", done: () => host.vcsOperation },
  {
    name: "checkout of another branch",
    start: () => checkoutBranch({ name: "main", remote: false }, worktree),
    done: () => host.vcsCheckout,
  },
  { name: "rollback", start: () => showRollbackDialog([edited]), own: "Rollback", done: () => host.vcsDiscard },
  { name: "stash", start: () => stashSilently(), done: () => host.vcsStashPush },
  {
    name: "deleting the branch and its worktree",
    start: () => deleteBranch("fix/CRT-733", project),
    own: "Delete",
    done: () => host.vcsRemoveWorktree,
  },
  { name: "deleting files in Changes", start: () => deleteFiles([file]), own: "Delete", done: () => host.fsDelete },
];

describe.each(cases)("$name", ({ start, own, done }) => {
  const ask = async () => {
    act(() => void start());
    if (own) await press(own);
    await screen.findByRole("dialog", { name: QUESTION });
  };

  it("asks with the agent, the task and the folder, and Cancel leaves everything", async () => {
    await ask();
    expect(screen.getByText(/Builder 1 works on CRT-733 in orders\.worktrees\/CRT-733\./)).toBeInTheDocument();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await waitFor(() => expect(cancel).toHaveFocus());
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: QUESTION })).toBeNull());
    await act(async () => {});
    expect(done()).not.toHaveBeenCalled();
  });

  it("goes on once the person says so", async () => {
    await ask();
    expect(done()).not.toHaveBeenCalled();
    await press("Continue Anyway");
    await waitFor(() => expect(done()).toHaveBeenCalled());
  });

  it("asks nothing where no agent works", async () => {
    stop();
    act(() => void start());
    if (own) await press(own);
    await waitFor(() => expect(done()).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: QUESTION })).toBeNull();
  });
});

describe("rolling back lines in the editor", () => {
  const open = () => {
    const view = new EditorView({ state: EditorState.create({ doc: "a\nB\nc\n", extensions: [hunkField] }) });
    view.dispatch({
      effects: setHunksEffect.of([{ kind: "modified", start: 1, lines: 1, oldStart: 1, oldLines: 1, oldText: "b\n" }]),
      selection: { anchor: 2 },
    });
    return view;
  };
  const rollBack = (view: EditorView, path = file) =>
    act(() => {
      expect(rollbackHunks({ view, path, hunks: hunksInSelection(view.state) })).toBe(true);
    });

  it("asks, and Cancel leaves the lines", async () => {
    const view = open();
    rollBack(view);
    await screen.findByRole("dialog", { name: QUESTION });
    expect(screen.getByText(/Builder 1 works on CRT-733 in orders\.worktrees\/CRT-733\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {});
    expect(view.state.doc.toString()).toBe("a\nB\nc\n");
  });

  it("takes them back once the person says so", async () => {
    const view = open();
    rollBack(view);
    await press("Continue Anyway");
    await waitFor(() => expect(view.state.doc.toString()).toBe("a\nb\nc\n"));
  });

  it("takes nothing back from a file that was written while it asked", async () => {
    const view = open();
    rollBack(view);
    await screen.findByRole("dialog", { name: QUESTION });
    view.dispatch({ changes: { from: 0, insert: "new\n" } });
    await press("Continue Anyway");
    await act(async () => {});
    expect(view.state.doc.toString()).toBe("new\na\nB\nc\n");
  });

  it("does it at once in the project", () => {
    const view = open();
    rollBack(view, `${project}/src/hours.ts`);
    expect(view.state.doc.toString()).toBe("a\nb\nc\n");
  });
});
