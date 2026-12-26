/**
 * A read that belongs to one page (the activity log, failures, cost): read when the page opens,
 * again every `everyMs` while it shows and nobody paused the view, and kept for the session, so
 * coming back to a page shows the last reading at once while it is read again.
 */
import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";
import { useProject } from "@/platform/project";
import { readError } from "../api";
import { useAzure, type Reading } from "../store";

const UNREAD: Reading<never> = { value: null, error: null, at: null, busy: false };

/** By project and key. */
const usePageReads = create<{ readings: Readonly<Record<string, Reading<unknown>>> }>(() => ({ readings: {} }));

const readingOf = (full: string) => usePageReads.getState().readings[full];

const put = (full: string, reading: Reading<unknown>) =>
  usePageReads.setState((s) => ({ readings: { ...s.readings, [full]: reading } }));

/** One read of a key at a time. */
const reading = new Map<string, Promise<void>>();

function readKey(full: string, read: () => Promise<unknown>): Promise<void> {
  const running = reading.get(full);
  if (running) return running;
  const run = (async () => {
    put(full, { ...(readingOf(full) ?? UNREAD), busy: true });
    try {
      const value = await read();
      put(full, { value, error: null, at: Date.now(), busy: false });
    } catch (e) {
      put(full, { ...(readingOf(full) ?? UNREAD), error: readError(e), busy: false });
    }
  })();
  reading.set(full, run);
  void run.finally(() => reading.delete(full));
  return run;
}

/** A reading younger than this is not read again when a page opens. */
const FRESH_MS = 20_000;

export interface PageReading<T> extends Reading<T> {
  /** Reads it again now. */
  retry: () => void;
}

/** `key` names what `read` reads; `null` reads nothing (yet). */
export function useAzureRead<T>(key: string | null, read: () => Promise<T>, everyMs = 0): PageReading<T> {
  const root = useProject((s) => s.project?.root ?? "");
  const paused = useAzure((s) => s.paused);
  const full = key === null ? null : `${root}\n${key}`;
  const value = usePageReads((s) => (full === null ? undefined : s.readings[full])) as Reading<T> | undefined;
  const reader = useRef(read);
  useEffect(() => {
    reader.current = read;
  });

  useEffect(() => {
    if (full === null) return;
    const last = readingOf(full);
    const stale = !last || last.at === null || Date.now() - last.at > FRESH_MS;
    // Paused: what was read stays; only what was never read is read.
    if (paused ? !last || last.value === null : stale) void readKey(full, () => reader.current());
    if (!(everyMs > 0) || paused) return;
    const timer = setInterval(() => {
      if (!document.hidden) void readKey(full, () => reader.current());
    }, everyMs);
    return () => clearInterval(timer);
  }, [full, everyMs, paused]);

  const retry = useCallback(() => {
    if (full !== null) void readKey(full, () => reader.current());
  }, [full]);
  return { ...(value ?? UNREAD), retry };
}
