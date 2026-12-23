/** The look-backs of the project, the newest first, and what their numbers are called. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { tx } from "@/platform/i18n";
import type { Retro, RetroModel, RetroSpan, RetroTime } from "@/platform/ipc";
import { factoryClient } from "../../client";
import { money } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { useFactory } from "../../store";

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

export function useRetros(): Retros {
  const [list, setList] = useState<readonly Retro[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One is made by itself after some finished tasks.
  const finished = useFactory((s) => s.factory?.cards.filter((c) => c.state === "done").length ?? 0);
  const read = useCallback(
    () =>
      factoryClient()
        .retros()
        .then(
          (all) => (setList(all), setError(null)),
          (e: unknown) => setError(why(e)),
        ),
    [],
  );
  useEffect(() => void read(), [read, finished]);
  const retros = useMemo(() => list && [...list].sort((a, b) => b.toMs - a.toMs), [list]);
  const make = async () => {
    setBusy(true);
    try {
      const made = await factoryClient().retroMake(retros?.[0]?.toMs ?? null);
      await read();
      return made;
    } catch (e) {
      setError(why(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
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
