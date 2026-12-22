/** What a view of one session reads: its steps, what it last said, and the file of a step. */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { usePaneShown } from "@/ui/paneShown";
import { atLatest, holdPlace, useFollow, type HeldPlace } from "../follow/followStore";
import { sessionSteps } from "../follow/sessionSteps";
import { useSnapshots } from "../follow/snapshots";
import { captionOf, type Step } from "../follow/steps";
import { loadEntries, useAgents } from "../store";
import { readCodePage, samePage, type CodePage } from "./code";

/** What `select` reads while the view is on screen; hidden, it keeps what it had. */
export function useShownAgents<T>(select: (s: ReturnType<typeof useAgents.getState>) => T): T {
  const shown = usePaneShown();
  const held = useRef<{ value: T } | null>(null);
  return useAgents((s) => {
    if (shown || !held.current) held.current = { value: select(s) };
    return held.current.value;
  });
}

/** The steps of `session`, oldest first. Its conversation is read in when nothing else did yet. */
export function useSessionSteps(session: string): readonly Step[] {
  const shown = usePaneShown();
  const missing = useAgents(
    (s) => shown && s.tasks.has(session) && !s.entries.has(session) && !s.entryLoads.has(session),
  );
  useEffect(() => {
    if (missing) void loadEntries(session);
  }, [missing, session]);
  return useShownAgents((s) => sessionSteps(session, s));
}

/** What the agent said last, in one line; "" before it said anything. */
export const useLastSaid = (session: string): string =>
  useShownAgents((s) => {
    const said = s.entries.get(session)?.findLast((e) => e.type === "agent" && e.text.trim());
    return said?.type === "agent" ? (captionOf(said.text)?.title ?? "") : "";
  });

interface Stand {
  /** The session's steps turn here. */
  followed: boolean;
  /** The step the reader is at, while followed. */
  at: string | null;
  /** Nothing came after it. */
  newest: boolean;
}

/**
 * Follows `session` in the view that calls this while it is `on` screen. Out of sight the view stays
 * as it was, and shows that until the session is followed in it again. `raise` takes the steps back
 * from another view on screen.
 */
export function useInPlace(session: string, on: boolean): Stand & { raise(): void } {
  const place = useRef<HeldPlace | null>(null);
  const here = useRef(false);
  const kept = useRef<{ session: string; stand: Stand } | null>(null);
  const [, look] = useReducer((n: number) => n + 1, 0);
  const stand = useFollow(
    useShallow((s) => {
      if (here.current || kept.current?.session !== session) {
        const followed = s.inPlace === session && s.task === session;
        kept.current = {
          session,
          stand: { followed, at: followed ? s.at : null, newest: !followed || atLatest(s) },
        };
      }
      return kept.current.stand;
    }),
  );
  useLayoutEffect(() => {
    if (!on) return;
    here.current = true;
    const own = holdPlace(session);
    place.current = own;
    look();
    return () => {
      here.current = false;
      place.current = null;
      own.leave();
    };
  }, [session, on]);
  const raise = useCallback(() => place.current?.raise(), []);
  return { ...stand, raise };
}

/** Changes when a call that writes the step's file starts or ends: the file is read again. */
const writesOf = (steps: readonly Step[], path: string | null) =>
  steps
    .filter((s) => s.place === "code" && s.path === path)
    .flatMap((s) => s.calls.map((c) => `${c.id}:${c.status}:${c.diffs.length}`))
    .join();

/** The file of `step`; undefined while it is read for the first time, null when nothing is left of it. */
export function useCodePage(session: string, step: Step, steps: readonly Step[]): CodePage | null | undefined {
  const shown = usePaneShown();
  const writes = writesOf(steps, step.path);
  const taken = useSnapshots((s) => s.get(session) ?? 0);
  const [read, setRead] = useState<{ step: string; page: CodePage | null } | null>(null);
  const latest = useRef(step);
  useLayoutEffect(() => {
    latest.current = step;
  });
  useEffect(() => {
    if (!shown) return;
    let live = true;
    void readCodePage(session, latest.current).then((page) => {
      if (live) setRead((r) => (r?.step === step.id && samePage(r.page, page) ? r : { step: step.id, page }));
    });
    return () => {
      live = false;
    };
  }, [session, step.id, writes, taken, shown]);
  return read?.step === step.id ? read.page : undefined;
}
