import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask, AgentWorkStatus } from "@/bindings";
import { useAgents } from "../store";
import { refreshWorkStatus, useSessionsUi } from "./sessionsState";

const mocks = vi.hoisted(() => ({ statuses: [] as AgentWorkStatus[] }));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  call: async <T>(promise: Promise<T>) => promise,
  commands: { agentWorkStatus: async () => mocks.statuses },
}));

const worktreeTask = (id: string): AgentTask =>
  ({ id, title: id, status: "ready", isolation: "worktree", cwd: `/dev/app.worktrees/${id}` }) as unknown as AgentTask;

const work = (task: string, worktreeRemoved: boolean): AgentWorkStatus => ({
  task,
  worktree: true,
  worktreeRemoved,
  branchExists: true,
  unmerged: 0,
  commits: 0,
  target: null,
  uncommitted: 0,
});

beforeEach(() => {
  useSessionsUi.setState({ status: new Map() });
  useAgents.setState({ tasks: new Map([["w", worktreeTask("w")]]), docked: "w", lastTask: "w" });
});

describe("a session whose worktree was removed", () => {
  it("stops being the window's session as its worktree goes", async () => {
    mocks.statuses = [work("w", false)];
    await refreshWorkStatus();
    expect(useAgents.getState().docked).toBe("w");

    mocks.statuses = [work("w", true)];
    await refreshWorkStatus();
    expect(useAgents.getState().docked).toBeNull();
    expect(useAgents.getState().lastTask).toBeNull();
  });

  it("stays open when opened again after its worktree went", async () => {
    mocks.statuses = [work("w", true)];
    await refreshWorkStatus();
    useAgents.setState({ docked: "w" });
    await refreshWorkStatus();
    expect(useAgents.getState().docked).toBe("w");
  });
});
