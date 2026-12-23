/** Tells Git's dialogs which of the team works in which folder, by the names the person knows. */
import type { FactorySnapshot } from "@/platform/ipc";
import { provideAgentsAtWork, type AgentAtWork } from "@/workbench/agentsAtWork";
import { taskName } from "../shared/names";
import { useFactory } from "../store";

type Known = Pick<FactorySnapshot, "cards" | "setAside" | "members">;

/** Also those that wait or are paused: what they have not committed is still in the folder. */
export function atWork(factory: Known | null | undefined): AgentAtWork[] {
  if (!factory) return [];
  return factory.members.flatMap(({ worktree, task, label, state }) =>
    worktree && task !== null && state !== "idle" && state !== "gone"
      ? [{ folder: worktree, name: label, task: taskName(task, factory) }]
      : [],
  );
}

export const startAgentsAtWork = (): (() => void) => provideAgentsAtWork(() => atWork(useFactory.getState().factory));
