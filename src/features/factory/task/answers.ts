/** Questions the person left behind on a task, and the answer that came after they had gone. */
import { useMemo } from "react";
import { create } from "zustand";
import type { TaskDetail } from "@/platform/ipc";
import { useFactory } from "../store";

/** For each task that was left, the person's questions nobody had answered by then. */
export const useLeftOpen = create<{ asked: ReadonlyMap<number, readonly string[]> }>(() => ({ asked: new Map() }));

export interface LateAnswer {
  task: number;
  /** Who answered. */
  by: string;
  /** The message with the answer, when it is known. */
  message: string | null;
}

const waits = (state: string) => state === "queued" || state === "pickedUp" || state === "blocked";

const unanswered = (detail: TaskDetail | undefined): string[] =>
  detail?.messages.filter((m) => m.author === "You" && m.deliveries.some((d) => waits(d.state))).map((m) => m.id) ?? [];

/** The newest answer to a question that was open when its task was left. */
export function lateAnswer(
  asked: ReadonlyMap<number, readonly string[]>,
  details: ReadonlyMap<number, TaskDetail>,
): LateAnswer | null {
  let found: (LateAnswer & { atMs: number }) | null = null;
  for (const [task, questions] of asked)
    for (const m of details.get(task)?.messages ?? []) {
      if (!questions.includes(m.id)) continue;
      for (const d of m.deliveries)
        if (d.state === "answered" && (!found || d.atMs >= found.atMs))
          found = { task, by: d.member ?? d.to, message: d.answer, atMs: d.atMs };
    }
  return found && { task: found.task, by: found.by, message: found.message };
}

export function useLateAnswer(): LateAnswer | null {
  const asked = useLeftOpen((s) => s.asked);
  const details = useFactory((s) => s.details);
  return useMemo(() => lateAnswer(asked, details), [asked, details]);
}

/** Notes what is still open when a task is left; coming back to it settles that. */
export function watchQuestions(): () => void {
  return useFactory.subscribe((s, was) => {
    if (s.openTask === was.openTask) return;
    const asked = new Map(useLeftOpen.getState().asked);
    if (was.openTask !== null) {
      const open = unanswered(was.details.get(was.openTask));
      if (open.length) asked.set(was.openTask, open);
    }
    if (s.openTask !== null) asked.delete(s.openTask);
    useLeftOpen.setState({ asked });
  });
}
