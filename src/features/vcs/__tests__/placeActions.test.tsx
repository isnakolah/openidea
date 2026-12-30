/**
 * What acts on "the" repository, entry by entry: while a worktree is shown each one works in it, and
 * none asks for or touches the project or its other repositories.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BranchInfo, FileStatus, ProjectInfo } from "@/bindings";

const host = vi.hoisted(() => ({
  answers: {} as Record<string, (...args: unknown[]) => unknown>,
  asked: [] as { command: string; args: unknown[] }[],
}));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  const commands = new Proxy(real.commands, {
    get:
      (_all, command: string) =>
      (...args: unknown[]) => {
        host.asked.push({ command, args });
        return Promise.resolve({ status: "ok", data: host.answers[command]?.(...args) ?? [] });
      },
  });
  return { ...real, isTauri: () => false, commands };
});
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));

import { executeAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { publishWorkPlaces, type WorkPlace } from "@/workbench/contributions";
import { MessagesHost } from "@/workbench/messages";
import { operationRepo, registerVcsActions } from "../actions";
import { activeRepository, installPlaceRepository } from "../activeRepository";
import { commitRepos } from "../changes";
import { branchToCopy } from "../copyBranchName";
import { VcsDialogHost } from "../dialogs";
import { registerHistoryActions, trackOperationContext } from "../historyActions";
import { goToRefRepositories } from "../logStore";
import { updateRepos } from "../remoteUi";
import { StashesPanel } from "../StashesPanel";
import { currentRepo, installVcsStore, refreshNow, useVcs } from "../store";
import { useSyncCommits } from "../syncCommitsState";
import { WorktreesPanel } from "../WorktreesPanel";

const project = "/dev/orders";
const kitchen = "/dev/orders/kitchen";
const worktree = "/dev/orders.worktrees/ORD-733";

const place = (over: Partial<WorkPlace>): WorkPlace => ({
  id: "project",
  root: project,
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
  ...over,
});
const places = [
  place({}),
  place({ id: "task:52", root: worktree, ref: "ORD-733", branch: "fix/ORD-733", task: 52, isProject: false, order: 1 }),
];
const info = (head: string): BranchInfo => ({
  head,
  headCommit: "a1b2c3d",
  upstream: null,
  ahead: 0,
  behind: 0,
  operation: head === "main" ? null : operation,
});
const root = (at: string) => ({
  root: at,
  branchRoot: at === worktree ? project : at,
  kind: "git",
  operation: at === worktree ? operation : null,
  head: at === worktree ? "fix/ORD-733" : "main",
  headCommit: "a1b2c3d",
  shallow: true,
  lfs: true,
  uninitializedSubmodules: ["lib"],
  place: at === worktree,
});
let operation: BranchInfo["operation"] = null;
let edited: FileStatus;
let stop: Array<() => void> = [];

const show = async () => {
  await refreshNow();
  publishWorkPlaces({ factory: true, tab: "task:52", places });
  await refreshNow();
};

beforeEach(() => {
  localStorage.clear();
  operation = null;
  const relPath = "src/hours.ts";
  edited = { path: `${worktree}/${relPath}`, relPath, staged: null, unstaged: "modified", renamedFrom: null };
  let shown: string | null = null;
  host.answers = {
    vcsShowPlace: (at) => (shown = at as string | null),
    vcsRoots: () => [root(project), root(kitchen), ...(shown ? [root(worktree)] : [])],
    vcsStatusPaths: (paths) => ((paths as string[]).includes(worktree) ? [edited] : []),
    vcsPushTargetChoices: () => ({ destination: null, destinations: [] }),
    vcsBranchInfo: (repo) => info(repo === worktree ? "fix/ORD-733" : "main"),
    vcsReadPatch: () => "--- a/src/hours.ts\n+++ b/src/hours.ts\n@@ -1 +1 @@\n-18\n+19\n",
  };
  useProject.setState({ project: { root: project, name: "orders", isGit: true, settings: {} } as ProjectInfo });
  stop = [
    installVcsStore(),
    installPlaceRepository(),
    registerVcsActions(),
    registerHistoryActions(),
    trackOperationContext(),
  ];
});

afterEach(() => {
  // What is still open would be there again in the next test.
  for (const dialog of screen.queryAllByRole("dialog")) fireEvent.keyDown(dialog, { key: "Escape" });
  cleanup();
  // The store forgets a project only while it follows it.
  useProject.setState({ project: null });
  stop.reverse().forEach((off) => off());
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
});

const press = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
const run = (action: string, arg?: unknown) => () => executeAction(action, arg);

interface Entry {
  name: string;
  start: () => unknown;
  /** The button that begins the work, where the action opens a dialog. */
  then?: string;
  /** The command that has to name the worktree. */
  command: string;
}
const entries: Entry[] = [
  { name: "Push", start: run("vcs.push"), command: "vcsPushTargetChoices" },
  { name: "Fetch", start: run("vcs.fetch"), command: "vcsRemote" },
  { name: "Fetch Full History", start: run("vcs.unshallow"), command: "vcsRemote" },
  { name: "Pull LFS Objects", start: run("vcs.lfsPull"), command: "vcsRemote" },
  { name: "Initialize Submodules", start: run("vcs.initSubmodules"), command: "vcsRemote" },
  { name: "Sync Submodule URLs", start: run("vcs.syncSubmodules"), command: "vcsRemote" },
  { name: "Pull", start: run("vcs.pull"), command: "vcsRemotes" },
  { name: "Merge", start: run("vcs.merge"), command: "vcsBranches" },
  { name: "Rebase", start: run("vcs.rebase"), command: "vcsBranches" },
  { name: "New Branch", start: run("vcs.newBranch"), command: "vcsBranches" },
  { name: "New Worktree", start: run("vcs.newWorktree"), command: "vcsBranches" },
  { name: "Checkout Tag or Revision", start: run("vcs.checkoutRevision"), command: "vcsTags" },
  { name: "New Tag", start: run("vcs.newTag"), command: "vcsTags" },
  { name: "Reset HEAD", start: run("vcs.resetHead"), then: "Reset", command: "vcsOperation" },
  { name: "Stash", start: run("vcs.stash"), then: "Create Stash", command: "vcsStashPush" },
  { name: "Manage Remotes", start: run("vcs.manageRemotes"), command: "vcsRemotes" },
  { name: "Define Remote", start: run("vcs.defineRemote"), command: "vcsRemotes" },
  { name: "Apply Patch", start: run("vcs.applyPatch", "/dev/late.patch"), command: "vcsPatchPreview" },
  { name: "Show Stash", start: () => render(<StashesPanel />), command: "vcsStashes" },
  { name: "Worktrees", start: () => render(<WorktreesPanel />), command: "vcsWorktrees" },
];

/** Everything the page asked for by a folder. */
const folders = () => host.asked.flatMap(({ args }) => args).flat();

it.each(entries)("$name works in the shown worktree", async ({ start, then, command }) => {
  await show();
  render(
    <>
      <VcsDialogHost />
      <MessagesHost />
    </>,
  );
  host.asked.length = 0;
  act(() => void start());
  if (then) await press(then);
  await waitFor(() =>
    expect(host.asked.filter((a) => a.command === command && a.args.flat().includes(worktree))).not.toEqual([]),
  );
  expect(folders()).not.toContain(kitchen);
  expect(folders()).not.toContain(project);
});

it("Unstash names the folder of the shown worktree", async () => {
  await show();
  render(<VcsDialogHost />);
  act(() => void executeAction("vcs.unstash"));
  expect(await screen.findByText("In orders.worktrees/ORD-733")).toBeInTheDocument();
});

it("Update, Commit, Create Patch, Log, Copy Branch Name and Incoming take the shown worktree", async () => {
  await show();
  expect(updateRepos({})).toEqual([worktree]);
  expect(commitRepos([edited], useVcs.getState().roots, currentRepo())).toEqual([worktree]);
  // With nothing ticked: Amend, or the end of a merge.
  expect(commitRepos([], useVcs.getState().roots, currentRepo())).toEqual([worktree]);
  expect(operationRepo(undefined)).toBe(worktree);
  expect(goToRefRepositories()).toEqual([worktree]);
  expect(branchToCopy()).toBe("fix/ORD-733");
  expect(activeRepository()).toBe(worktree);
  await executeAction("vcs.syncCommits");
  await waitFor(() => expect(useSyncCommits.getState().source?.repo).toBe(worktree));
});

it.each([
  ["vcs.rebase.skip", "rebase", null, "vcsRebaseWithEditor", { kind: "skip" }],
  ["vcs.cherryPick.abort", "cherry-pick", "Abort", "vcsOperation", { op: "abort" }],
  ["vcs.rebase.abort", "rebase", "Abort", "vcsOperation", { op: "abort" }],
] as const)("%s acts on what is going on in the shown worktree", async (action, going, then, command, op) => {
  operation = going;
  await show();
  render(
    <>
      <VcsDialogHost />
      <MessagesHost />
    </>,
  );
  host.asked.length = 0;
  act(() => void executeAction(action));
  if (then) await press(then);
  await waitFor(() => expect(host.asked.map((a) => a.command)).toContain(command));
  const { args } = host.asked.find((a) => a.command === command)!;
  expect(args[0]).toBe(worktree);
  expect(args).toContainEqual(expect.objectContaining(op));
});

it("Resolve Conflicts lists the files of the shown worktree", async () => {
  edited = { ...edited, unstaged: "conflicted" };
  await show();
  render(<VcsDialogHost />);
  act(() => void executeAction("vcs.resolveConflicts"));
  const dialog = await screen.findByRole("dialog", { name: "Conflicts" });
  expect(dialog).toHaveTextContent("hours.ts");
  expect(dialog).toHaveTextContent("In orders.worktrees/ORD-733");
});
