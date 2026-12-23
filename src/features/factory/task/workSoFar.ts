/** What the worktree of a task that is being built changes, before anything is handed over. */
import { useEffect } from "react";
import { create } from "zustand";
import type { TaskDetail } from "@/platform/ipc";
import { usePaneShown } from "@/ui/paneShown";
import { factoryClient } from "../client";
import { useFactory } from "../store";
import { parsePatch, type PatchFile } from "./patch";
import { currentCandidate, waitingDecision } from "./places";
import { stageOf } from "./standing";

export interface Work {
  /** The commit it started from. */
  base: string;
  diff: string;
  files: PatchFile[];
}

const useWorks = create<{ of: Readonly<Record<number, Work>> }>(() => ({ of: {} }));

/** An agent that writes a file tells nobody: the worktree is looked at this often. */
const READ_AGAIN_MS = 15_000;

/** Somebody builds it and has handed nothing over. */
function isUnfinished(detail: TaskDetail): boolean {
  const { workspace } = detail;
  return !currentCandidate(detail) && stageOf(detail) === "building" && workspace.state === "ready" && !!workspace.path;
}

const made = (detail: TaskDetail, of: Readonly<Record<number, Work>>): Work | null => {
  const work = of[detail.card.id];
  return work?.files.length && isUnfinished(detail) ? work : null;
};

/** A change that a question proposes is shown before the work. */
const shown = (detail: TaskDetail, of: Readonly<Record<number, Work>>): Work | null =>
  waitingDecision(detail, useFactory.getState().factory?.decisions ?? [])?.diff ? null : made(detail, of);

export const workOf = (detail: TaskDetail) => shown(detail, useWorks.getState().of);
/** `null` when there is none: nothing is changed yet, or it was handed over. */
export const useWork = (detail: TaskDetail) => useWorks((s) => shown(detail, s.of));

/** The same, also while a proposal stands before it. */
export const useWorkBehind = (detail: TaskDetail) => useWorks((s) => made(detail, s.of));

/** The last question asked for a task: an answer that was overtaken shows older work. */
const asked = new Map<number, number>();

async function read(task: number): Promise<void> {
  const turn = (asked.get(task) ?? 0) + 1;
  asked.set(task, turn);
  // A host from before this question, or a worktree that is just being made: what is known stays.
  const work = await factoryClient()
    .workDiff(task)
    .catch(() => null);
  if (!work || asked.get(task) !== turn || useWorks.getState().of[task]?.diff === work.diff) return;
  useWorks.setState((s) => ({ of: { ...s.of, [task]: { ...work, files: parsePatch(work.diff) } } }));
}

/** Keeps the work of the task on screen up to date. */
export function useReadWork(detail: TaskDetail): void {
  const seen = usePaneShown();
  const task = seen && isUnfinished(detail) ? detail.card.id : null;
  useEffect(() => {
    if (task === null) return;
    void read(task);
    const timer = window.setInterval(() => void read(task), READ_AGAIN_MS);
    return () => window.clearInterval(timer);
    // Read again too when the factory says that the task changed.
  }, [task, detail]);
}

/** "1 file, +3 −0" of it. */
export const sizeOf = ({ files }: Work) => ({
  files: files.length,
  added: files.reduce((n, f) => n + f.added, 0),
  removed: files.reduce((n, f) => n + f.removed, 0),
});
