/** What a paused factory says: what stopped with it, and what of this window still runs. */
import { useEffect, useLayoutEffect } from "react";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { runningAgentTasks, runningProcesses } from "@/workbench/contributions";
import { worded } from "../shared/hostWords";
import { plainNames } from "../shared/names";

const LOOK_MS = 2000;

interface StillRunning {
  /** Agent sessions, by their id. */
  sessions: ReadonlySet<string>;
  /** The person's own runs, by name. */
  runs: readonly string[];
}

const useStill = create<{ now: StillRunning | null }>(() => ({ now: null }));
let watchers = 0;
let round = 0;
let timer: ReturnType<typeof setInterval> | undefined;

async function look() {
  const mine = round;
  const [agents, runs] = await Promise.all([runningAgentTasks().catch(() => []), runningProcesses().catch(() => [])]);
  if (mine === round)
    useStill.setState({ now: { sessions: new Set(agents.map((a) => a.id)), runs: runs.map((r) => r.name) } });
}

/** Nobody tells when one ends, so it is asked while the state shows: once for every place that shows it. */
function watch(): () => void {
  if (++watchers === 1) {
    void look();
    timer = setInterval(() => void look(), LOOK_MS);
  }
  return () => {
    if (--watchers > 0) return;
    clearInterval(timer);
    round++;
    useStill.setState({ now: null });
  };
}

export interface PausedSaid {
  /** Somebody still ends a step: the factory is pausing. */
  ending: boolean;
  /** Why it was paused, when that was said. */
  why: string | null;
  /** All there is to say, for the tooltip and a screen reader. */
  whole: string;
  runs: readonly string[];
}

/** `null` while the factory works, or its computer is out of reach. `shown`: the place that says it is on screen. */
export function usePaused(factory: FactorySnapshot | null | undefined, shown: boolean): PausedSaid | null {
  const tx = useTx();
  const still = useStill((s) => s.now);
  const on = !!factory?.paused && factory.host.connected;
  useEffect(() => (on && shown ? watch() : undefined), [on, shown]);
  if (!factory || !on) return null;
  const paused = factory.members.filter((m) => m.role !== "lead" && m.task !== null && m.state === "paused");
  // They have a moment to end their turn before they are stopped.
  const ending = paused.filter((m) => m.session !== null && still?.sessions.has(m.session)).length;
  const stopped = paused.length - ending;
  const runs = still?.runs ?? [];
  const count = runs.length;
  const why = factory.pausedReason ? plainNames(worded(factory.pausedReason)) : null;
  const state =
    ending > 0
      ? tx("Everyone stops at the next safe point. Every step so far is saved.")
      : why
        ? tx("The factory is paused.")
        : `${tx("The factory is paused.")} ${tx("Every step so far is saved.")}`;
  const said = still
    ? [
        paused.length === 0 && tx("No agent was at work."),
        stopped > 0 && (stopped === 1 ? tx("Stopped: 1 agent.") : tx`Stopped: ${stopped} agents.`),
        ending > 0 && (ending === 1 ? tx("1 agent is ending its step.") : tx`${ending} agents are ending their step.`),
        count > 0 && (count === 1 ? tx("Still running: 1 run.") : tx`Still running: ${count} runs.`),
      ].filter(Boolean)
    : [];
  return { ending: ending > 0, why, whole: [state, why, said.join(" ")].filter(Boolean).join("\n"), runs };
}

/** How many of the Lead's lines are on screen. */
const useLeadLines = create<{ count: number }>(() => ({ count: 0 }));

/** Told by the Lead's line itself: its window can be hidden, or show another conversation. */
export function useAsLeadLine(shown: boolean): void {
  useLayoutEffect(() => {
    if (!shown) return;
    useLeadLines.setState((s) => ({ count: s.count + 1 }));
    return () => useLeadLines.setState((s) => ({ count: s.count - 1 }));
  }, [shown]);
}

export const useLeadLineShown = () => useLeadLines((s) => s.count > 0);
