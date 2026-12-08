import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentTask, ProjectInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { useAgents } from "./store";
import { actsInWorktree, retargetWindow, windowShows } from "./retarget";
import * as workItemSwitch from "./workItemSwitch";

const project = (root: string, projects?: string[]) =>
  ({ root, name: "app", workspace: projects ? { projects } : null }) as unknown as ProjectInfo;

const task = (patch: Partial<AgentTask> = {}) =>
  ({
    id: "t1",
    title: "Fix",
    status: "running",
    provider: "claude",
    isolation: "worktree",
    toolProfile: "workbench",
    cwd: "/p/app.worktrees/fix",
    branch: "agent/fix",
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    queue: [],
    ...patch,
  }) as AgentTask;

afterEach(() => {
  useProject.setState({ project: null });
  useAgents.setState({ tasks: new Map() });
  vi.restoreAllMocks();
});

describe("retargeting the window to a worktree session", () => {
  it("applies to a session that works through the IDE in a worktree only", () => {
    expect(actsInWorktree(task())).toBe(true);
    expect(actsInWorktree(task({ toolProfile: "native" }))).toBe(false);
    expect(actsInWorktree(task({ isolation: "local", cwd: "/p/app" }))).toBe(false);
  });

  it("knows whether the window shows the checkout, a workspace's projects included", () => {
    expect(windowShows(project("/p/app.worktrees/fix/"), "/p/app.worktrees/fix")).toBe(true);
    expect(windowShows(project("/p/app"), "/p/app.worktrees/fix")).toBe(false);
    expect(windowShows(project("/w", ["/p/app.worktrees/fix"]), "/p/app.worktrees/fix")).toBe(true);
    expect(windowShows(null, "/p/app")).toBe(false);
  });

  it("does nothing when the window already shows the worktree, or for a session in the checkout", async () => {
    const swap = vi.spyOn(workItemSwitch, "switchToWorkItem").mockResolvedValue();
    useProject.setState({ project: project("/p/app.worktrees/fix") });
    useAgents.setState({ tasks: new Map([["t1", task()]]) });
    await retargetWindow("t1");
    useProject.setState({ project: project("/p/app") });
    useAgents.setState({ tasks: new Map([["t1", task({ isolation: "local", cwd: "/p/app" })]]) });
    await retargetWindow("t1");
    await retargetWindow("missing");
    expect(swap).not.toHaveBeenCalled();
  });
});
