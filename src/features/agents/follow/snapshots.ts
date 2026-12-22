/**
 * The files as the followed agent's edits left them, by step, so a step opened later shows what
 * it did then and not what the file became since.
 */
import { commands } from "@/bindings";
import { create } from "zustand";
import { call } from "@/platform/ipc";
import { editTexts } from "./model";
import type { EditText } from "./ranges";
import { undoEdits, type Step } from "./steps";

export interface Snapshot {
  /** Null: the step created the file. */
  before: string | null;
  after: string;
}

/** The newest steps of a long session; a bigger file isn't kept. */
const MAX_KEPT = 60;
const MAX_CHARS = 1_000_000;

const kept = new Map<string, Snapshot>();
const keyOf = (task: string, step: Step) => `${task}/${step.id}`;

/** How many were taken of each task: who shows a step whose edit just ended reads its text again. */
export const useSnapshots = create<ReadonlyMap<string, number>>(() => new Map());

export const clearSnapshots = () => kept.clear();

export const readFile = (path: string): Promise<string | null> => call(commands.fsReadText(path)).catch(() => null);

export const stepEdits = (step: Step): EditText[] =>
  step.path ? step.calls.flatMap((c) => (c.status === "completed" ? editTexts(c, step.path!) : [])) : [];

/** The step's file before it, worked out from `after`; undefined when nothing tells. */
async function textBefore(task: string, step: Step, after: string): Promise<string | null | undefined> {
  const edits = stepEdits(step);
  // A call that wrote the whole file of nothing created it.
  if (edits.length === 1 && !edits[0]!.oldText && edits[0]!.newText === after) return null;
  const undone = edits.length ? undoEdits(after, edits) : null;
  if (undone !== null) return undone;
  return call(commands.agentBaseText(task, step.path!, "lastTurn")).catch(() => undefined);
}

/** An edit of `step` just finished: keeps its file as it is now. */
export async function keepSnapshot(task: string, step: Step): Promise<void> {
  if (!step.path) return;
  const after = await readFile(step.path);
  if (after === null || after.length > MAX_CHARS) return;
  const before = await textBefore(task, step, after);
  if (before === undefined) return;
  // Kept from the step's first edit on: its later edits only move the end.
  const key = keyOf(task, step);
  const first = kept.get(key);
  kept.delete(key);
  kept.set(key, { before: first ? first.before : before, after });
  for (const id of kept.keys()) {
    if (kept.size <= MAX_KEPT) break;
    kept.delete(id);
  }
  useSnapshots.setState((s) => new Map(s).set(task, (s.get(task) ?? 0) + 1), true);
}

/** What a step changed: against the file now when it still stands there, else as it was then. */
export type StepText =
  | { live: true; before: string | null; after: string }
  /** `part`: only the lines its edits carry, for a file nobody kept. */
  | { live: false; before: string | null; after: string; part?: boolean };

export async function stepText(task: string, step: Step): Promise<StepText | null> {
  return step.path ? stepTextIn(task, step, await readFile(step.path)) : null;
}

/** `stepText` with the file as it is `now`; null when it is gone. */
export function stepTextIn(task: string, step: Step, now: string | null): StepText | null {
  const snapshot = kept.get(keyOf(task, step));
  if (snapshot) return { live: snapshot.after === now, ...snapshot };
  // Before this window followed: the edits' own texts, in the file when they are all still there.
  const edits = stepEdits(step);
  if (!edits.length) return null;
  const before = now === null ? null : undoEdits(now, edits);
  if (now !== null && before !== null) return { live: true, before, after: now };
  const join = (pick: (e: EditText) => string) => edits.map(pick).join("\n\n");
  return { live: false, before: join((e) => e.oldText) || null, after: join((e) => e.newText), part: true };
}
