/** The look-backs of the project, the newest first, and what their numbers are called. */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { Retro, RetroModel, RetroSpan, RetroTime } from "@/platform/ipc";
import { factoryClient } from "../../client";
import { money } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { useFactory } from "../../store";
import { change } from "../change";
import { reopening } from "./spent";

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Retros {
  /** `null` until they were read. */
  retros: readonly Retro[] | null;
  error: string | null;
  busy: boolean;
  read: () => Promise<void>;
  /** Looks back now at what was finished since the last time; `null` when it could not. */
  make: () => Promise<Retro | null>;
}

interface Shared {
  list: readonly Retro[] | null;
  error: string | null;
  busy: boolean;
}

const UNREAD: Shared = { list: null, error: null, busy: false };

/** One list for Health and the Plan: an answer given in one shows in the other. */
const useShared = create<Shared>(() => UNREAD);

/** Views that show it. The last one that goes takes the list with it. */
let shown = 0;
/** The reading the list waits for; an answer that was overtaken is dropped. */
let turn = 0;
let reading: Promise<void> | null = null;

function read(): Promise<void> {
  const mine = ++turn;
  const done = factoryClient()
    .retros()
    .then(
      (list) => void (mine === turn && useShared.setState({ list, error: null })),
      (e: unknown) => void (mine === turn && useShared.setState({ error: why(e) })),
    )
    .finally(() => {
      if (reading === done) reading = null;
    });
  reading = done;
  return done;
}

async function make(): Promise<Retro | null> {
  if (useShared.getState().busy) return null;
  const mine = useFactory.getState().factory?.projectId;
  const here = () => useFactory.getState().factory?.projectId === mine;
  useShared.setState({ busy: true });
  try {
    const made = await factoryClient().retroMake(newestFirst(useShared.getState().list)?.[0]?.toMs ?? null);
    if (!here()) return null;
    await read();
    return made;
  } catch (e) {
    if (here()) useShared.setState({ error: why(e) });
    return null;
  } finally {
    useShared.setState({ busy: false });
  }
}

/** Says yes or no to a proposal of a look-back. */
export async function answerProposal(proposal: string, approve: boolean): Promise<boolean> {
  if (!(await change({ type: "answerProposal", proposal, approve }))) return false;
  await read();
  return true;
}

/** Takes the answer to a proposal back: it waits again. */
export async function reopenProposal(proposal: string): Promise<boolean> {
  if (!(await change(reopening(proposal)))) return false;
  await read();
  return true;
}

const newestFirst = (list: readonly Retro[] | null) => list && [...list].sort((a, b) => b.toMs - a.toMs);

export function useRetros(): Retros {
  const { list, error, busy } = useShared();
  const project = useFactory((s) => s.factory?.projectId);
  // One is made by itself after some finished tasks.
  const finished = useFactory((s) => s.factory?.cards.filter((c) => c.state === "done").length ?? 0);
  useEffect(() => {
    shown++;
    return () => {
      if (--shown > 0) return;
      turn++;
      reading = null;
      useShared.setState(UNREAD);
    };
  }, [project]);
  useEffect(() => {
    // Every view on the page asks for the same.
    if (!reading) void read();
  }, [project, finished]);
  const retros = useMemo(() => newestFirst(list), [list]);
  return { retros, error, busy, read, make };
}

const SPANS: Record<RetroSpan, string> = {
  building: "Building",
  testing: "Testing",
  waitingForTester: "Waiting for a Tester",
  waitingForYou: "Waiting for you",
  buildingAgain: "Building again",
};
const ORDER = Object.keys(SPANS) as RetroSpan[];

/** What an older look-back called them. */
const WRITTEN: Record<string, RetroSpan> = {
  Building: "building",
  Testing: "testing",
  "Waiting to be tried out": "waitingForTester",
  "Waiting for you": "waitingForYou",
  "Fixing returns": "buildingAgain",
};

const spanOf = ({ span, what }: RetroTime): RetroSpan | null => span ?? WRITTEN[what] ?? null;

interface Spent {
  name: string;
  ms: number;
  /** Nothing went on in it, or it was done before. */
  lost: boolean;
}

/** Where the time went, in the order the work goes. */
export const spentIn = (times: readonly RetroTime[]): Spent[] =>
  times
    .map((time) => ({ time, span: spanOf(time) }))
    .sort((a, b) => (a.span ? ORDER.indexOf(a.span) : ORDER.length) - (b.span ? ORDER.indexOf(b.span) : ORDER.length))
    .map(({ time, span }) => ({
      name: span ? tx(SPANS[span]) : tx(time.what),
      ms: time.ms,
      lost: span !== null && span !== "building" && span !== "testing",
    }));

const SIZES = { small: "Small", medium: "Medium", large: "Large" } as const;

/** "Medium"; an older look-back says it in words of its own. */
export const sizeOf = ({ size, work }: RetroModel): string => (size ? tx(SIZES[size]) : worded(work));

/** What the tasks of a row cost, as far as it was reported. */
export function costOf({ costUsd, atLeastUsd }: RetroModel): { text: string; tip?: string } {
  if (costUsd !== null) return { text: money(costUsd) };
  if (atLeastUsd == null) return { text: tx("Unknown") };
  return { text: `${money(atLeastUsd)}+`, tip: tx("At least this much: a part of the cost was not reported") };
}
