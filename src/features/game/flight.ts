/** The flight recorder of a running game: the last minute's pictures, input and state. */
import { useCallback, useEffect, useState } from "react";
import { pictureUrl } from "./clip";
import type { TrackMark } from "./Track";
import { ask } from "./source";

interface Flight {
  now: number;
  ticksPerSecond: number;
  frames: { tick: number }[];
  /** Ticks whose state can be put back. */
  moments: number[];
  inputs: { at: number; pressed?: boolean }[];
}

export interface FlightView {
  /** From the oldest picture to now. */
  durationMs: number;
  /** Where the person looks; the end is now. */
  ms: number;
  /** The game's own time there. */
  gameMs: number;
  marks: TrackMark[];
  /** The earlier tick the person looks at; `null` at the end, which is the present. */
  looking: number | null;
  /** The picture of an earlier moment; `null` at the end. */
  picture: string | null;
  /** The tick to go back to from here; `null` at the end or without a kept state. */
  tick: number | null;
  /** The game's time at the kept state that going back really reaches: the last one up to here. */
  backMs: number | null;
  seek(ms: number): void;
}

/** The recorder of a game that stands still; `null` while it runs or has none. */
export function useFlight(game: number | null, still: boolean, version: number): FlightView | null {
  // What was read counts only for the standstill it was read in.
  const stand = still ? `${game}/${version}` : "";
  const [read, setRead] = useState<{ stand: string; flight: Flight } | null>(null);
  const [looked, setLooked] = useState<{ stand: string; tick: number | null } | null>(null);
  const [taken, setTaken] = useState<{ stand: string; tick: number; picture: string } | null>(null);
  const flight = stand && read?.stand === stand ? read.flight : null;
  const at = stand && looked?.stand === stand ? looked.tick : null;
  useEffect(() => {
    if (game === null || !stand) return;
    let live = true;
    ask(game, "flight").then(
      ({ value }) => {
        if (live && (value as Flight).frames.length) setRead({ stand, flight: value as Flight });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [game, stand]);
  useEffect(() => {
    if (game === null || at === null) return;
    let live = true;
    ask(game, "flightFrame", { tick: at }).then(
      ({ picture: jpg }) => {
        if (live && jpg) setTaken({ stand, tick: at, picture: pictureUrl(jpg) });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [game, stand, at]);
  // The next standstill is another moment.
  useEffect(
    () => () => {
      setRead(null);
      setLooked(null);
      setTaken(null);
    },
    [game, still],
  );
  const first = flight?.frames[0]?.tick ?? 0;
  const perMs = (flight?.ticksPerSecond ?? 60) / 1000;
  const now = flight?.now ?? 0;
  const seek = useCallback(
    (ms: number) => {
      const tick = Math.round(first + ms * perMs);
      setLooked({ stand, tick: tick >= now - 2 ? null : tick });
    },
    [stand, first, perMs, now],
  );
  if (!flight) return null;
  const tick = at ?? now;
  const kept = at === null ? undefined : flight.moments.findLast((m) => m <= at);
  return {
    durationMs: (now - first) / perMs,
    ms: (tick - first) / perMs,
    gameMs: tick / perMs,
    marks: [...new Set(flight.inputs.filter((i) => i.pressed && i.at >= first).map((i) => i.at))].map((tick) => ({
      ms: (tick - first) / perMs,
    })),
    looking: at,
    // While the next picture loads, the last one stays.
    picture: at !== null && taken?.stand === stand ? taken.picture : null,
    tick: kept === undefined ? null : at,
    backMs: kept === undefined ? null : kept / perMs,
    seek,
  };
}
