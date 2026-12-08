/**
 * Pause and Step for agent sessions that work through the IDE: while a session is paused, its
 * next IDE tool call that changes or runs something waits before it runs ("Paused before: …"),
 * Step lets that one call through and Resume lets the session go on. The IDE holds the call
 * (`Registry::call_from`); the agent's own reads are never held.
 */
import { create } from "zustand";
import type { AgentPauseState, AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import type { Action } from "@/platform/actions";
import { call, onIdeEvent } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { maybeEditorService } from "@/workbench/contributions";
import { useFollow } from "./follow/followStore";
import { SESSION_KIND, isBusy } from "./model";
import { useAgents } from "./store";

interface PauseStore {
  /** Paused sessions (or ones still holding a call), by task id. */
  states: ReadonlyMap<string, AgentPauseState>;
}

export const usePause = create<PauseStore>(() => ({ states: new Map() }));

export function applyPauseState(state: AgentPauseState) {
  usePause.setState((s) => {
    const states = new Map(s.states);
    if (state.paused || state.held) states.set(state.taskId, state);
    else states.delete(state.taskId);
    return { states };
  });
}

/** Whether `task` is paused. */
export const isPaused = (task: string | null | undefined) => !!task && !!usePause.getState().states.get(task)?.paused;

/** Pause applies to sessions whose edits and commands go through the IDE. */
export const canPause = (task: AgentTask | undefined): task is AgentTask =>
  !!task && task.toolProfile === "workbench" && task.status !== "archived";

export async function setPaused(task: string, paused: boolean) {
  await call(commands.agentSetPaused(task, paused));
}

export async function stepTask(task: string) {
  await call(commands.agentStep(task));
}

/**
 * The session a Pause or Step without an argument is for: the conversation on screen, else the
 * one Follow shows, else the docked one.
 */
export function pauseTarget(arg?: unknown): AgentTask | undefined {
  const s = useAgents.getState();
  if (typeof arg === "string") return s.tasks.get(arg);
  const input = maybeEditorService()?.activeInput?.();
  const ids = [
    input?.kind === SESSION_KIND ? (input.data as { task: string }).task : null,
    useFollow.getState().task,
    s.docked,
  ];
  for (const id of ids) {
    const task = id ? s.tasks.get(id) : undefined;
    if (canPause(task)) return task;
  }
  return undefined;
}

/** Pause while the session works, Resume while it is paused. */
export function togglePause(arg?: unknown) {
  const task = pauseTarget(arg);
  if (!task) return;
  const paused = isPaused(task.id);
  if (!paused && !isBusy(task.status)) return;
  void setPaused(task.id, !paused);
}

export const pauseActions: Action[] = [
  {
    id: "agents.togglePause",
    title: "Pause Agent",
    description:
      "Pauses the agent session that works through the IDE: its next edit or command waits before it runs, until Step or Resume. Again to resume.",
    category: "Agents",
    icon: "pause",
    when: "projectOpen",
    keywords: ["agent", "pause", "resume", "hold", "step"],
    enabled: ({ arg }) => {
      const task = pauseTarget(arg);
      return !!task && (isPaused(task.id) || isBusy(task.status));
    },
    toggled: () => isPaused(pauseTarget()?.id),
    run: ({ arg }) => togglePause(arg),
  },
  {
    id: "agents.stepAgent",
    title: "Step Agent",
    description: "Lets the paused agent session's waiting edit or command run, and holds the one after it.",
    category: "Agents",
    icon: "step-over",
    when: "projectOpen",
    keywords: ["agent", "pause", "step", "next", "one"],
    enabled: ({ arg }) => isPaused(pauseTarget(arg)?.id),
    run: ({ arg }) => {
      const task = pauseTarget(arg);
      if (task && isPaused(task.id)) void stepTask(task.id);
    },
  },
];

/** Keeps the pause states of the project's sessions, from the host's events. */
export function trackPauses(): () => void {
  const off = onIdeEvent("agentPause", (event) => applyPauseState(event.state));
  const load = () => {
    usePause.setState({ states: new Map() });
    if (!useProject.getState().project) return;
    void call(commands.agentPauseStates())
      .then((states) => {
        for (const state of states) applyPauseState(state);
      })
      .catch(() => undefined);
  };
  load();
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project?.root !== prev.project?.root) load();
  });
  return () => {
    off();
    offProject();
    usePause.setState({ states: new Map() });
  };
}
