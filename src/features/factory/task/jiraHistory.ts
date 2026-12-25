/** What was done to a ticket, as Jira kept it: read while somebody looks at it, and quiet when it can't be read. */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { JiraActivity, JiraDossier } from "@/platform/ipc";
import { usePaneShown } from "@/ui/paneShown";
import { factoryClient } from "../client";
import { inProject, useInProject } from "../shared/inProject";
import { onReadAgain } from "./jira";

/** What is older is read again, while it is on the screen. */
const KEPT_MS = 2 * 60_000;
const LOOK_MS = 30_000;

/** The person, as the record names them too. */
export const YOU = "You";

interface Read {
  /** As read last; it stays when Jira can't be read later. */
  events: readonly JiraActivity[];
  failed: boolean;
  atMs: number;
}

/**
 * `reads`: by the project and the key. `me`: by project, the name its Jira shows for the person. Its history has only
 * the names people are shown by.
 */
const useHistories = create<{ reads: Readonly<Record<string, Read>>; me: Readonly<Record<string, string>> }>(() => ({
  reads: {},
  me: {},
}));

const NONE: readonly JiraActivity[] = [];
const reading = new Set<string>();

async function refresh(key: string, again = false): Promise<void> {
  const at = inProject(key);
  const last = useHistories.getState().reads[at];
  if (reading.has(at) || (!again && last && Date.now() - last.atMs < KEPT_MS)) return;
  reading.add(at);
  let read: Read;
  try {
    read = { events: await factoryClient().ticketHistory(key), failed: false, atMs: Date.now() };
  } catch {
    // Whoever shows it says that a part is missing.
    read = { events: last?.events ?? NONE, failed: true, atMs: Date.now() };
  }
  reading.delete(at);
  useHistories.setState((s) => ({ reads: { ...s.reads, [at]: read } }));
}

// Only what somebody has looked at.
onReadAgain((key) => void (useHistories.getState().reads[inProject(key)] && refresh(key, true)));

/** What was done to ticket `key`, with the person as `YOU`. Empty while it is read and when Jira can't be read. */
export function useJiraHistory(key: string | null): readonly JiraActivity[] {
  const seen = usePaneShown();
  const at = useInProject(key);
  useEffect(() => {
    if (key === null || !seen) return;
    void refresh(key);
    const timer = window.setInterval(() => void refresh(key), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [key, at, seen]);
  const events = useHistories((s) => (at === null ? NONE : (s.reads[at]?.events ?? NONE)));
  const mine = useInProject("");
  const me = useHistories((s) => (mine === null ? undefined : s.me[mine]));
  return useMemo(() => {
    if (!me) return events;
    const name = (who: string | null) => (who === me ? YOU : who);
    return events.map((e) => ({
      ...e,
      author: name(e.author),
      ...(e.kind === "assignee" && { from: name(e.from), to: name(e.to) }),
    }));
  }, [events, me]);
}

/** How reading that history went: `missing` when the last try failed. Reads nothing itself. */
export function useJiraHistoryState(key: string | null): "reading" | "read" | "missing" {
  const at = useInProject(key);
  return useHistories((s) => {
    if (at === null) return "read";
    const read = s.reads[at];
    return !read ? "reading" : read.failed ? "missing" : "read";
  });
}

/** Learns from a ticket the person is on what name Jira shows for them. */
export function rememberMe(dossier: JiraDossier | null): void {
  if (!dossier?.me) return;
  const { issue, comments, me } = dossier;
  const people = [issue.assignee, issue.reporter, ...comments.map((c) => c.author)];
  const name = people.find((p) => p?.name === me)?.displayName;
  const mine = inProject("");
  if (name && useHistories.getState().me[mine] !== name)
    useHistories.setState((s) => ({ me: { ...s.me, [mine]: name } }));
}

export function forgetJiraHistory(): void {
  reading.clear();
  useHistories.setState({ reads: {}, me: {} });
}
