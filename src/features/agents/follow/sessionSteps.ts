/**
 * The steps of any session, read from its conversation once for everyone who shows them (Follow,
 * its Live view, its tile), and the same objects until something of them changes.
 */
import type { AgentEntry } from "@/bindings";
import { useAgents } from "../store";
import { stepsOf, type Step } from "./steps";

interface Known {
  entries: readonly AgentEntry[];
  revision: number;
  /** The entries as they were read: streamed ones are replaced inside `entries`. */
  seen: readonly AgentEntry[];
  steps: readonly Step[];
}

const NONE: readonly Step[] = [];
const known = new Map<string, Known>();

/** Whether the steps are the same after `seen` became `now`: the agent only said or thought more since its last call. */
function onlyTalk(seen: readonly AgentEntry[], now: readonly AgentEntry[]): boolean {
  if (now.length < seen.length) return false;
  let called = false;
  for (let i = now.length - 1; i >= 0; i--) {
    const tool = now[i]!.type === "tool";
    if (now[i] !== seen[i] && (tool || called)) return false;
    called ||= tool;
  }
  return true;
}

const sameStep = (a: Step, b: Step) =>
  a.id === b.id &&
  a.title === b.title &&
  a.why === b.why &&
  a.turn === b.turn &&
  a.calls.length === b.calls.length &&
  a.calls.every((c, i) => c === b.calls[i]);

/** `next` with the steps of `before` that are still the same. */
function reuse(before: readonly Step[], next: readonly Step[]): readonly Step[] {
  const out = next.map((s, i) => (before[i] && sameStep(before[i], s) ? before[i] : s));
  return out.length === before.length && out.every((s, i) => s === before[i]) ? before : out;
}

export function sessionSteps(session: string, s = useAgents.getState()): readonly Step[] {
  const entries = s.entries.get(session);
  if (!entries) {
    known.delete(session);
    return NONE;
  }
  const revision = s.entryRevisions.get(session) ?? 0;
  const have = known.get(session);
  if (have?.entries === entries && have.revision === revision) return have.steps;
  const steps = have && onlyTalk(have.seen, entries) ? have.steps : reuse(have?.steps ?? NONE, stepsOf(entries));
  known.set(session, { entries, revision, seen: [...entries], steps });
  return steps;
}
