import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowCard } from "@/bindings";
import { registerAction } from "@/platform/actions";
import {
  PUSH_CURRENT_BRANCH_ACTION,
  provideNotificationService,
  type ChatCardActionArgs,
  type PushCurrentBranchArgs,
} from "@/workbench/contributions";
import { commitPlanned } from "./commitActions";

const api = vi.hoisted(() => ({
  status: [] as { path: string; relPath: string; staged: string | null; unstaged: string | null }[],
  commits: [] as { repo: string; message: string; stage: string[]; exclude: string[] }[],
  confirmed: true,
  failCommit: false,
}));

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    call: (p: unknown) => p,
    commands: {
      ...real.commands,
      vcsRoots: () => Promise.resolve([{ root: "/repo", branchRoot: "/repo", kind: "git", operation: null }]),
      vcsStatus: () => Promise.resolve(api.status),
      vcsCommit: (repo: string, message: string, o: { stage: string[]; exclude: string[] }) => {
        if (api.failCommit) return Promise.reject(new Error("hook failed"));
        api.commits.push({ repo, message, stage: o.stage, exclude: o.exclude });
        return Promise.resolve(`sha${api.commits.length}`);
      },
    },
  };
});

vi.mock("@/workbench/messages", () => ({ confirm: () => Promise.resolve(api.confirmed) }));

const notes: { level: string; title: string }[] = [];
const pushes: string[] = [];
let offPush: () => void = () => {};

beforeEach(() => {
  api.commits = [];
  api.confirmed = true;
  api.failCommit = false;
  api.status = ["a.ts", "b.ts", "c.ts", "local.env"].map((p) => ({
    path: `/repo/${p}`,
    relPath: p,
    staged: p === "local.env" ? "modified" : null,
    unstaged: "modified",
  }));
  notes.length = 0;
  pushes.length = 0;
  provideNotificationService({ notify: (n) => void notes.push(n) } as Parameters<typeof provideNotificationService>[0]);
  offPush = registerAction({
    id: PUSH_CURRENT_BRANCH_ACTION,
    title: "Push",
    run: ({ arg }) => {
      const a = arg as PushCurrentBranchArgs;
      pushes.push(a.repo);
      a.onDone?.(true);
    },
  });
});

afterEach(() => offPush());

const card: WorkflowCard = {
  id: "commits-1",
  kind: "commits",
  state: "active",
  data: {
    commits: [
      { sha: "old", subject: "Made", files: 1 },
      { subject: "First", body: "Why", files: ["a.ts", "gone.ts"] },
      { subject: "Nothing changed", files: ["gone.ts"] },
      { subject: "Second", files: ["c.ts"] },
    ],
  },
};

function args() {
  const a = { cancel: vi.fn(), report: vi.fn() };
  const full: ChatCardActionArgs = { task: "t1", card, action: "commit", cwd: "/repo", ...a };
  return { full, ...a };
}

describe("the commits card's Commit", () => {
  it("makes the planned commits in order with only their changed files", async () => {
    const a = args();
    await commitPlanned(a.full, false);
    expect(api.commits).toEqual([
      { repo: "/repo", message: "First\n\nWhy", stage: ["/repo/a.ts"], exclude: ["/repo/local.env"] },
      { repo: "/repo", message: "Second", stage: ["/repo/c.ts"], exclude: ["/repo/local.env"] },
    ]);
    expect(pushes).toEqual([]);
    expect(a.cancel).not.toHaveBeenCalled();
    const note = a.report.mock.calls[0]![0] as string;
    expect(note).toContain('sha1 "First"');
    expect(note).toContain('sha2 "Second"');
    expect(note).toContain("2 other changed files left uncommitted");
    expect(note).not.toContain("push");
    expect(notes).toEqual([expect.objectContaining({ level: "info", title: "Made 2 commits" })]);
  });

  it("pushes the branch for Commit and Push", async () => {
    const a = args();
    await commitPlanned(a.full, true);
    expect(api.commits).toHaveLength(2);
    expect(pushes).toEqual(["/repo"]);
    expect(a.report.mock.calls[0]![0]).toContain("pushed the branch");
  });

  it("does nothing when the user cancels", async () => {
    api.confirmed = false;
    const a = args();
    await commitPlanned(a.full, true);
    expect(api.commits).toEqual([]);
    expect(pushes).toEqual([]);
    expect(a.cancel).toHaveBeenCalled();
    expect(a.report).not.toHaveBeenCalled();
    expect(notes).toEqual([]);
  });

  it("only says what failed when no commit could be made", async () => {
    api.failCommit = true;
    const a = args();
    await commitPlanned(a.full, true);
    expect(pushes).toEqual([]);
    expect(a.cancel).toHaveBeenCalled();
    expect(notes).toEqual([expect.objectContaining({ level: "error", title: "Couldn't commit" })]);
  });

  it("commits nothing when none of the planned files changed", async () => {
    api.status = api.status.filter((s) => s.relPath === "b.ts");
    const a = args();
    await commitPlanned(a.full, false);
    expect(api.commits).toEqual([]);
    expect(a.cancel).toHaveBeenCalled();
  });
});
