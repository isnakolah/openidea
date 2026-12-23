/** What waits for the person over the Lead's message box, on every page: most urgent first. */
import { create } from "zustand";
import type { Decision, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { needsOf, type Need } from "../shared/needs";
import { inOneVoice } from "../shared/voice";
import { isFixed, waitingDecisions } from "./model";

export interface Wait {
  key: string;
  /** The task it is about; `null` for the whole project. */
  task: number | null;
  /** Of the task, or of the project. */
  title: string;
  question: string;
  why: string | null;
  /** Something stands still until it is answered, so it can't be put off. */
  blocking: boolean;
  /** Answered here. */
  decision: Decision | null;
  /** Taken care of where it was asked: a comment in Jira, a drafted reply. */
  need: Need | null;
}

/** Blocking first, each group oldest first; what was put off is left out unless it blocks by now. */
export function waitsOf(
  factory: FactorySnapshot,
  details: ReadonlyMap<number, TaskDetail>,
  later: ReadonlySet<string>,
): Wait[] {
  if (isFixed(factory)) return [];
  const cards = [...factory.cards, ...factory.setAside];
  const waiting = waitingDecisions(factory);
  const asked = new Set(waiting.map((d) => d.id));
  // A task's own copy of a question can be older than the board's, which says what still waits.
  const isOld = (task: number, key: string) =>
    !asked.has(key) && !!details.get(task)?.decisions.some((d) => d.id === key);
  const needs = new Map(
    factory.cards
      .filter((c) => c.state !== "done")
      .sort((a, b) => a.sinceMs - b.sinceMs || a.id - b.id)
      .map((c) => [c.id, needsOf(factory, c.id, details.get(c.id)).filter((n) => !isOld(c.id, n.key))]),
  );
  const out = waiting.map((d): Wait => {
    const known = d.task === null ? undefined : needs.get(d.task)?.find((n) => n.key === d.id);
    return {
      key: d.id,
      task: d.task,
      title: cards.find((c) => c.id === d.task)?.title ?? factory.title,
      question: inOneVoice(d.question),
      why: d.why && inOneVoice(d.why),
      blocking: known?.blocking ?? (d.task !== null || d.blocks.length > 0),
      decision: d,
      need: null,
    };
  });
  for (const [task, all] of needs) {
    const card = cards.find((c) => c.id === task)!;
    // Of those who ask from outside, the first: the others are in the task, and one answer may do for them.
    const first = card.state === "planned" ? undefined : all.find((n) => n.kind === "asks");
    const own = all.filter((n) => !asked.has(n.key) && (n.kind !== "asks" || n === first));
    for (const need of own)
      out.push({
        key: need.key,
        task,
        title: card.title,
        question: need.words ? `${need.text}: ${need.words}` : need.text,
        why: null,
        blocking: need.blocking,
        decision: null,
        need,
      });
    // It waits for the person without a question of its own: a result to look at.
    if (card.state === "needsYou" && !all.some((n) => n.blocking) && !out.some((w) => w.task === task && w.blocking))
      out.push({
        key: `look:${task}:${card.sinceMs}`,
        task,
        title: card.title,
        question: inOneVoice(card.line) || card.title,
        why: null,
        blocking: true,
        decision: null,
        need: null,
      });
  }
  const shown = out.filter((w) => w.blocking || !later.has(w.key));
  return [...shown.filter((w) => w.blocking), ...shown.filter((w) => !w.blocking)];
}

const LATER_KEY = "openidea.factory.later";
/** Old entries go: what they put off was settled long ago. */
const MOST_LATER = 200;

function storedLater(): readonly string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(LATER_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function keepLater(later: readonly string[]) {
  useWaits.setState({ later });
  try {
    localStorage.setItem(LATER_KEY, JSON.stringify(later));
  } catch {
    // Not kept: the choice lasts this session.
  }
}

interface WaitsState {
  /** The one that is open; the first when it is gone. */
  open: string | null;
  /** Put off, as `project:key`. */
  later: readonly string[];
}

export const useWaits = create<WaitsState>(() => ({ open: null, later: storedLater() }));

const inProject = (project: string, key: string) => `${project}:${key}`;

export const laterIn = (later: readonly string[], project: string): ReadonlySet<string> =>
  new Set(later.flatMap((k) => (k.startsWith(`${project}:`) ? [k.slice(project.length + 1)] : [])));

export function putOff(project: string, key: string): void {
  const { later } = useWaits.getState();
  keepLater([...later.filter((k) => k !== inProject(project, key)), inProject(project, key)].slice(-MOST_LATER));
}

/** Opens `key` in the dock, also when it was put off. */
export function showWait(project: string, key: string): void {
  const { later } = useWaits.getState();
  if (later.includes(inProject(project, key))) keepLater(later.filter((k) => k !== inProject(project, key)));
  useWaits.setState({ open: key });
}
