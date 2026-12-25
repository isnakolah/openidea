/** Going to the question about the first work in a repository, from wherever it is asked. */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";

/** A page that shows no question by then has none. */
const WAITS_MS = 10_000;

/** The page whose question takes the keyboard. */
export const useAskedFor = create<{ task: number; untilMs: number } | null>(() => null);

export async function showFirstWork(task: number): Promise<void> {
  await executeAction("factory.task.open", { task });
  // The page takes the keyboard when it opens; its question comes after that.
  useAskedFor.setState({ task, untilMs: Date.now() + WAITS_MS }, true);
}

/** Whether the question of `task` is to take the keyboard, once. */
export function takeAskedFor(task: number): boolean {
  const asked = useAskedFor.getState();
  if (asked?.task !== task) return false;
  useAskedFor.setState(null, true);
  return Date.now() <= asked.untilMs;
}
