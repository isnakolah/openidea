import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeEvent } from "@/bindings";

const handlers = new Map<string, (event: IdeEvent) => void>();
const notify = vi.fn();
const executeAction = vi.fn(async () => true);

vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  onIdeEvent: (type: string, handler: (event: IdeEvent) => void) => {
    handlers.set(type, handler);
    return () => handlers.delete(type);
  },
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction: (...args: unknown[]) => executeAction(...(args as [])),
}));

const { outsideCommitNotice, watchOutsideCommits } = await import("./outsideCommit");

describe("changes an agent made outside the Commit window", () => {
  beforeEach(() => {
    handlers.clear();
    notify.mockClear();
    executeAction.mockClear();
  });

  it("names the branch and the commit", () => {
    const repo = "/p";
    expect(
      outsideCommitNotice("Claude Code", { kind: "branch", repo, name: "main", from: "1", to: "3f2a1c9e00" }),
    ).toEqual({
      title: "Claude Code moved branch main outside the Commit window: 3f2a1c9",
      commit: "3f2a1c9e00",
    });
    expect(
      outsideCommitNotice("Claude Code", { kind: "branch", repo, name: "x", from: "1", to: null }).commit,
    ).toBeNull();
    expect(
      outsideCommitNotice("Claude Code", { kind: "push", repo, remoteRef: "origin/main", commit: "abcdef123" }).title,
    ).toBe("Claude Code pushed abcdef1 to origin/main outside the Commit window");
    expect(outsideCommitNotice("Claude Code", { kind: "config", path: "/p/.claude/settings.json" }).title).toBe(
      "Claude Code changed its own configuration settings.json outside the IDE",
    );
  });

  it("tells the user, with Show in Git Log for a commit", () => {
    const stop = watchOutsideCommits();
    handlers.get("agentOutsideCommit")!({
      type: "agentOutsideCommit",
      taskId: "t1",
      provider: "Claude Code",
      changes: [
        { kind: "branch", repo: "/p", name: "main", from: "1", to: "3f2a1c9e00" },
        { kind: "config", path: "/p/.mcp.json" },
      ],
    } as IdeEvent);
    expect(notify).toHaveBeenCalledTimes(2);
    const [branch, config] = notify.mock.calls.map((c) => c[0]);
    expect(branch).toMatchObject({
      level: "warning",
      title: "Claude Code moved branch main outside the Commit window: 3f2a1c9",
    });
    expect(branch.actions.map((a: { label: string }) => a.label)).toEqual(["Show in Git Log"]);
    branch.actions[0].run();
    expect(executeAction).toHaveBeenCalledWith("vcs.showCommit", "3f2a1c9e00");
    expect(config.actions).toEqual([]);
    stop();
    expect(handlers.size).toBe(0);
  });
});
