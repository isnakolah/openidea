/** What waits for the person over the Lead's message box, on every page: what blocks first, as on the board. */
import { create } from "zustand";
import { tx as txNow } from "@/platform/i18n";
import type { Decision, FactorySnapshot, TaskCard, TaskDetail } from "@/platform/ipc";
import { nameOf, titleBeside } from "../shared/names";
import { needsOf, type Need } from "../shared/needs";
import { inOneVoice } from "../shared/voice";
import { COLUMNS, columnOf, holdsNothing, isFixed, waitingDecisions } from "./model";

export interface Wait {
  key: string;
  /** The task it is about; `null` for the whole project. */
  task: number | null;
  /** What the task is called: "ORD-733", "#50", "PR 8790"; `null` for the whole project. */
  ref: string | null;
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

/** Where each task stands on the board, lane by lane; what is about the whole project comes before them. */
function placesOn(cards: readonly TaskCard[]): (w: Wait) => number {
  const order = [...cards].sort((a, b) => COLUMNS.indexOf(columnOf(a)) - COLUMNS.indexOf(columnOf(b)));
  const at = new Map(order.map((c, i) => [c.id, i]));
  return ({ task }) => (task === null ? -1 : (at.get(task) ?? cards.length));
}

/**
 * Everything that waits, also what was put off: blocking first, each group in the board's order. `tx` as for
 * `needsOf`. `outside` is what other parts of the factory add (`provideWaits`); it is about the whole project.
 */
export function waitsOf(
  factory: FactorySnapshot,
  details: ReadonlyMap<number, TaskDetail>,
  tx: typeof txNow = txNow,
  outside: readonly Wait[] = [],
): Wait[] {
  if (isFixed(factory)) return [...outside];
  const cards = [...factory.cards, ...factory.setAside];
  const waiting = waitingDecisions(factory);
  const asked = new Set(waiting.map((d) => d.id));
  // A task's own copy of a question can be older than the board's, which says what still waits.
  const isOld = (task: number, key: string) =>
    !asked.has(key) && !!details.get(task)?.decisions.some((d) => d.id === key);
  const needs = new Map(
    factory.cards
      .filter((c) => c.state !== "done")
      .map((c) => [c.id, needsOf(factory, c.id, details.get(c.id), tx).filter((n) => !isOld(c.id, n.key))]),
  );
  const out = waiting.map((d): Wait => {
    const known = d.task === null ? undefined : needs.get(d.task)?.find((n) => n.key === d.id);
    const card = cards.find((c) => c.id === d.task) ?? null;
    return {
      key: d.id,
      task: d.task,
      ref: card && nameOf(card),
      title: card ? titleBeside(card) : factory.title,
      question: inOneVoice(d.question),
      why: d.why && inOneVoice(d.why),
      blocking: !holdsNothing(d) && (known?.blocking ?? (d.task !== null || d.blocks.length > 0)),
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
        ref: nameOf(card),
        title: titleBeside(card),
        question: need.words ? `${need.text}: ${need.words}` : need.text,
        why: null,
        blocking: need.blocking,
        decision: null,
        need,
      });
    // It waits for the person without a question of its own: a result to look at.
    if (card.state === "needsYou" && !all.some((n) => n.blocking) && !out.some((w) => w.task === task && w.blocking)) {
      const line = inOneVoice(card.line);
      out.push({
        key: `look:${task}:${card.sinceMs}`,
        task,
        ref: nameOf(card),
        // Without a line of its own the title is what there is to say, and it is said once.
        title: line ? titleBeside(card) : "",
        question: line || titleBeside(card),
        why: null,
        blocking: true,
        decision: null,
        need: null,
      });
    }
  }
  out.push(...outside.filter((w) => !out.some((o) => o.key === w.key)));
  const place = placesOn(factory.cards);
  return out.sort((a, b) => Number(b.blocking) - Number(a.blocking) || place(a) - place(b));
}

/** What waits from outside the factory's own record, by who said it: Azure's approvals, alerts and access. */
const useOutside = create<{ bySource: Readonly<Record<string, readonly Wait[]>> }>(() => ({ bySource: {} }));

let flat: { of: Readonly<Record<string, readonly Wait[]>>; waits: readonly Wait[] } | null = null;
const flatOf = (bySource: Readonly<Record<string, readonly Wait[]>>): readonly Wait[] => {
  if (flat?.of !== bySource) flat = { of: bySource, waits: Object.values(bySource).flat() };
  return flat.waits;
};

/** What waits from `source` now, in place of what it said before; nothing takes its waits away. */
export function provideWaits(source: string, waits: readonly Wait[]): void {
  useOutside.setState((s) => {
    const others = Object.fromEntries(Object.entries(s.bySource).filter(([from]) => from !== source));
    return { bySource: waits.length ? { ...others, [source]: waits } : others };
  });
}

export const useOutsideWaits = (): readonly Wait[] => useOutside((s) => flatOf(s.bySource));

/** What was put off is shown again only when it blocks by now. */
export const isPutOff = (wait: Wait, later: ReadonlySet<string>) => !wait.blocking && later.has(wait.key);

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

/** Opens the first of `keys` in the dock, and puts back those that were put off. */
export function showWait(project: string, ...keys: readonly string[]): void {
  const { later } = useWaits.getState();
  const back = new Set(keys.map((key) => inProject(project, key)));
  if (later.some((k) => back.has(k))) keepLater(later.filter((k) => !back.has(k)));
  useWaits.setState({ open: keys[0] ?? null });
}
