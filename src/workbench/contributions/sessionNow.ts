/**
 * What a session does at this moment, for a feature that waits for its answer: a software factory's Lead. The agents
 * feature reads it out of the session's own conversation.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

export interface SessionStep {
  /** `read`, `edit`, `execute`, `search`, `fetch`, `think`… */
  kind: string;
  /** The tool as the agent calls it (`board_read`); "" when it does not say. */
  tool: string;
  file: string | null;
}

export interface SessionNow {
  state: "starting" | "running" | "asks" | "idle" | "failed" | "limited";
  /** Why it failed, as the agent said it. */
  error: string | null;
  /** The message it works on; `null` between turns. */
  asked: string | null;
  /** The messages after that one, the next first. */
  waiting: readonly string[];
  step: SessionStep | null;
  /** The last words it wrote in this turn, "" before there are any. */
  said: string;
  /** The connection to the model broke, and it tries again. */
  retrying: boolean;
  /** Its last sign of life. */
  heardMs: number;
}

export interface SessionWatch {
  /** The same object until something of it changes; `null` for a session this window does not know. */
  read(session: string): SessionNow | null;
  subscribe(listener: () => void): () => void;
  /** Has its conversation read, when nothing did yet. */
  need(session: string): void;
}

const useWatch = create<{ watch: SessionWatch | null }>(() => ({ watch: null }));

export function provideSessionNow(watch: SessionWatch): () => void {
  useWatch.setState({ watch });
  return () => useWatch.setState((s) => (s.watch === watch ? { watch: null } : s));
}

/** `null` without a session, or while nothing is known of it. */
export function useSessionNow(session: string | null): SessionNow | null {
  const watch = useWatch((s) => s.watch);
  const now = useSyncExternalStore(
    useCallback((changed) => watch?.subscribe(changed) ?? (() => {}), [watch]),
    () => (session === null ? null : (watch?.read(session) ?? null)),
  );
  const isKnown = now !== null;
  useEffect(() => {
    if (session !== null && isKnown) watch?.need(session);
  }, [watch, session, isKnown]);
  return now;
}
