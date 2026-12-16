/** The flows Claude means to build, before it builds them: the user unticks what they don't want. */
import { create } from "zustand";
import { tellChat } from "./claude";
import { saysWhatIsDone } from "./good";
import { setBuilding, useProposals } from "./proposals";
import { tx } from "@/platform/i18n";

export interface PlannedFlow {
  title: string;
  /** What it covers, in a few words. */
  about: string;
}

export interface Plan {
  id: string;
  agent: string | null;
  flows: readonly PlannedFlow[];
  /** Titles the user unticked. */
  without: readonly string[];
}

export const usePlans = create<{ list: readonly Plan[] }>(() => ({ list: [] }));

/** The calls that wait for an answer, by plan. A plan outlives its call when the turn ends first. */
const waiting = new Map<string, (answer: string) => void>();
/** A tool call is given up after ten minutes. */
const PATIENCE = 9 * 60_000;
let nextId = 1;

const drop = (id: string) => usePlans.setState((s) => ({ list: s.list.filter((p) => p.id !== id) }));
const named = (flows: readonly PlannedFlow[]) => flows.map((f) => `"${f.title}"`).join(", ");
const build = (flows: readonly PlannedFlow[], left: readonly PlannedFlow[]) =>
  `Build ${flows.length === 1 ? "this one" : `these ${flows.length}`}, one propose_flow each, under these titles: ${named(flows)}.` +
  (left.length ? ` The user doesn't want ${named(left)}: don't build ${left.length === 1 ? "it" : "them"}.` : "");

/** `plan_flows`: waits for the user's choice. One flow needs no plan. */
export function planFlows(given: unknown, agent: string | null, patience = PATIENCE): Promise<string> {
  const flows = (Array.isArray(given) ? given : [])
    .map((f: { title?: unknown; about?: unknown }) => ({
      title: typeof f?.title === "string" ? f.title.trim() : "",
      about: typeof f?.about === "string" ? f.about.trim() : "",
    }))
    .filter((f, i, all) => f.title && all.findIndex((x) => x.title === f.title) === i);
  if (!flows.length) return Promise.resolve("The plan names no flow. Give each one a title: what a person does.");
  // The user chooses by these names, so they are right before anyone sees them.
  const unclear = flows.filter((f) => !saysWhatIsDone(f.title));
  if (unclear.length)
    return Promise.resolve(
      `Not shown to the user yet. ${named(unclear)}: not what a person does. Use titles like "Complete a todo" and call plan_flows again.`,
    );
  if (flows.length === 1) {
    setBuilding([flows[0]!.title]);
    return Promise.resolve(`One flow needs no plan. ${build(flows, [])}`);
  }
  // A new plan of the same chat replaces the one before it.
  for (const p of usePlans.getState().list) if (p.agent === agent) answer(p.id, "The user was given a newer plan.");
  const id = `plan:${nextId++}`;
  // "Building the Todos endpoints" becomes the flows themselves.
  setBuilding([]);
  usePlans.setState((s) => ({ list: [...s.list, { id, agent, flows, without: [] }] }));
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve(
        "The user hasn't chosen yet. Say in one sentence that the plan waits for them, then end your turn: their choice comes as a message.",
      );
    }, patience);
    waiting.set(id, (text) => {
      clearTimeout(timer);
      waiting.delete(id);
      resolve(text);
    });
  });
}

function answer(id: string, text: string): boolean {
  drop(id);
  const tell = waiting.get(id);
  tell?.(text);
  return !!tell;
}

export const tick = (id: string, title: string, on: boolean) =>
  usePlans.setState((s) => ({
    list: s.list.map((p) =>
      p.id === id ? { ...p, without: on ? p.without.filter((t) => t !== title) : [...p.without, title] } : p,
    ),
  }));

/** Builds the ticked ones. */
export async function buildPlan(id: string): Promise<void> {
  const plan = usePlans.getState().list.find((p) => p.id === id);
  if (!plan) return;
  const flows = plan.flows.filter((f) => !plan.without.includes(f.title));
  const left = plan.flows.filter((f) => plan.without.includes(f.title));
  if (!flows.length) return dropPlan(id);
  setBuilding([...new Set([...useProposals.getState().building, ...flows.map((f) => f.title)])]);
  const text = build(flows, left);
  if (!answer(id, text)) await tellChat({ label: tx("The plan") }, text, plan.agent);
}

export function dropPlan(id: string): void {
  answer(id, "The user wants none of these flows. Don't build any; ask what they want instead.");
}

/** Its call is over with the turn. The plan stays, and the answer to it goes as a message. */
export function plansTurnEnded(taskId: string): void {
  for (const p of usePlans.getState().list) if (p.agent === taskId) waiting.get(p.id)?.("");
}
