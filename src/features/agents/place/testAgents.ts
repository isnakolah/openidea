/** Sessions for the tests of the Agents window. */
import type { AgentTask, ProjectInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { useAgentPlace } from "@/workbench/contributions";
import { useAutomations } from "../automationsModel";
import { useSessionsUi } from "../sessions/sessionsState";
import { useAgents } from "../store";
import { useAgentsWindow } from "./windowState";

export const NOW = new Date(2026, 5, 15, 12, 0).getTime();

export const session = (id: string, over: Partial<AgentTask> = {}): AgentTask =>
  ({
    id,
    title: id,
    status: "ready",
    isolation: "local",
    provider: "claude",
    model: null,
    cwd: "/project",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: NOW - 60_000,
    updatedMs: NOW - 60_000,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...over,
  }) as AgentTask;

/** One in a worktree of its own. */
export const copy = (id: string, over: Partial<AgentTask> = {}) =>
  session(id, { isolation: "worktree", cwd: `/worktrees/${id}`, branch: `agent/${id}`, ...over });

export function seedAgents(tasks: readonly AgentTask[]) {
  useProject.setState({ project: { root: "/project", name: "project", isGit: true } as unknown as ProjectInfo });
  useSessionsUi.setState({ open: false, select: null, status: new Map() });
  useAutomations.setState({ automatedRunFilter: "attention" });
  useAgentsWindow.setState({ searching: false, query: "" });
  useAgentPlace.setState({
    sources: [],
    sides: [],
    picked: null,
    views: {},
    folded: false,
    finished: false,
    writing: null,
    side: null,
  });
  useAgents.setState({
    loaded: true,
    error: null,
    tasks: new Map(tasks.map((t) => [t.id, t])),
    quietTasks: new Set(),
    entries: new Map(),
    changes: new Map(),
    unread: new Set(),
    awaitingCommit: new Set(),
    awaitingPush: new Set(),
    external: [],
    importing: new Set(),
    docked: null,
    homeOpen: false,
    lastTask: null,
    previousTask: null,
  });
}
