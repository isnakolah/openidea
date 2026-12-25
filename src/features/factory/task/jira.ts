/** The Jira ticket a page is about: read while its page is open and now and then, moved only by the person. */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { JiraDossier, JiraIssue, LeadChange, PullRequest, TaskDetail } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { factoryClient } from "../client";
import { inProject, useInProject } from "../shared/inProject";

/** The ticket is read again this often while its page is open. */
const READ_AGAIN_MS = 3 * 60_000;

export interface TicketRead {
  /** The ticket with its comments and files as read now or, when Jira can't be read, last. */
  dossier: JiraDossier | null;
  /** Why it can't be read. */
  failed: string | null;
  reading: boolean;
}

/** By the project and the key. `tickets`: as they were read last, or moved here since. */
const useTickets = create<{
  tickets: Readonly<Record<string, JiraIssue>>;
  reads: Readonly<Record<string, TicketRead>>;
}>(() => ({ tickets: {}, reads: {} }));

const remember = (at: string, issue: JiraIssue) =>
  useTickets.setState((s) => ({ tickets: { ...s.tickets, [at]: issue } }));

export const rememberTicket = (issue: JiraIssue) => remember(inProject(issue.key), issue);

export const forgetTickets = () => useTickets.setState({ tickets: {}, reads: {} });

const FIRST: TicketRead = { dossier: null, failed: null, reading: true };
const NONE: TicketRead = { dossier: null, failed: null, reading: false };

const setRead = (at: string, change: Partial<TicketRead>) =>
  useTickets.setState((s) => ({ reads: { ...s.reads, [at]: { ...(s.reads[at] ?? FIRST), ...change } } }));

/** The last reading asked for a ticket: one that was overtaken says nothing. */
const asked = new Map<string, number>();

/** The ticket as it was read by whoever shows it; reads nothing itself. */
export const useKnownDossier = (key: string | null): JiraDossier | null => {
  const at = useInProject(key);
  return useTickets((s) => (at === null ? null : (s.reads[at]?.dossier ?? null)));
};

/** Jira may be out of reach or not set up: `null` then, and the page says why. */
export async function readTicket(key: string): Promise<JiraIssue | null> {
  const at = inProject(key);
  const turn = (asked.get(at) ?? 0) + 1;
  asked.set(at, turn);
  try {
    const dossier = await factoryClient().ticket(key);
    if (asked.get(at) === turn) {
      remember(at.slice(0, -key.length) + dossier.issue.key, dossier.issue);
      setRead(at, { dossier, failed: dossier.offline, reading: false });
    }
    return dossier.issue;
  } catch (e) {
    if (asked.get(at) === turn) setRead(at, { failed: e instanceof Error ? e.message : String(e), reading: false });
    return null;
  }
}

const withIt = new Set<(key: string) => void>();

/** What else is known of a ticket is read again together with it. */
export const onReadAgain = (read: (key: string) => void) => void withIt.add(read);

/** Reads the ticket because the person asked for it: the page says that it reads. */
export function readAgain(key: string): void {
  setRead(inProject(key), { reading: true });
  for (const read of withIt) read(key);
  void readTicket(key);
}

const watched = new Map<string, { by: number; timer: number }>();

/** Several parts of a page show the ticket; it is read once for all of them. `at`: the key in its project. */
function watch(key: string, at: string): () => void {
  const now = watched.get(at) ?? { by: 0, timer: 0 };
  if (now.by++ === 0) {
    watched.set(at, now);
    void readTicket(key);
    now.timer = window.setInterval(() => void readTicket(key), READ_AGAIN_MS);
  }
  return () => {
    if (--now.by > 0) return;
    window.clearInterval(now.timer);
    watched.delete(at);
  };
}

/** The ticket's key in the project; reads the ticket while the caller is mounted. */
function useWatched(key: string | null): string | null {
  const at = useInProject(key);
  useEffect(() => (key === null || at === null ? undefined : watch(key, at)), [key, at]);
  return at;
}

/** Ticket `key` with all that belongs to it, kept up to date while the caller is mounted. */
export function useDossier(key: string | null): TicketRead {
  const at = useWatched(key);
  const read = useTickets((s) => (at === null ? NONE : (s.reads[at] ?? FIRST)));
  // A move in Jira, here or from the ticket's task, shows before the ticket is read again.
  const known = useTickets((s) => (at === null ? undefined : s.tickets[at]));
  return useMemo(
    () => (read.dossier && known ? { ...read, dossier: { ...read.dossier, issue: known } } : read),
    [read, known],
  );
}

/** The ticket as it was read last, without reading it. */
export const useKnownTicket = (key: string): JiraIssue | null => {
  const at = useInProject(key);
  return useTickets((s) => (at === null ? null : (s.tickets[at] ?? null)));
};

export const knownTicket = (key: string): JiraIssue | null => useTickets.getState().tickets[inProject(key)] ?? null;

/** The statuses a pull request leads to when the project's workflow names none. */
const TARGETS = { review: "Review", merged: "Testing" };

const same = (a: string | null | undefined, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase();

/** The status the ticket should be in for how its pull request stands, when Jira offers the move there. */
export function nextStatus(
  issue: Pick<JiraIssue, "status" | "transitions">,
  pr: Pick<PullRequest, "state"> | null,
  configured: Readonly<Record<string, string>> | null | undefined,
): string | null {
  const step = pr?.state === "open" ? "review" : pr?.state === "merged" ? "merged" : null;
  if (!step) return null;
  const target = configured?.[step]?.trim() || TARGETS[step];
  if (same(issue.status?.name, target)) return null;
  return issue.transitions.some((t) => same(t.to?.name, target) || same(t.name, target)) ? target : null;
}

export const useNextStatus = (issue: JiraIssue | null, pr: PullRequest | null): string | null =>
  useProjectWorkflow((s) => (issue ? nextStatus(issue, pr, s.workflow?.jira?.transitions) : null));

/** The change with which the team linked the ticket by itself, while it can be taken back. */
export const linkedByTeam = ({ changes }: TaskDetail): LeadChange | undefined =>
  changes.find((c) => c.undoable && !c.undone && /^Linked [A-Z][A-Z0-9]*-\d+\b(?! to )/.test(c.what));
