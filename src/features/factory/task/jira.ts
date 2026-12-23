/** The Jira ticket a task is for: read when its page opens and now and then, moved only by the person. */
import { useEffect } from "react";
import { create } from "zustand";
import type { JiraIssue, LeadChange, PullRequest, TaskDetail } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { factoryClient } from "../client";

/** The ticket is read again this often while its task's page is open. */
const READ_AGAIN_MS = 3 * 60_000;

/** Tickets by key, as they were read last. */
const useTickets = create<{ tickets: Readonly<Record<string, JiraIssue>> }>(() => ({ tickets: {} }));

export const rememberTicket = (issue: JiraIssue) =>
  useTickets.setState((s) => ({ tickets: { ...s.tickets, [issue.key]: issue } }));

/** Jira may be out of reach or not set up: the task says then what it knows itself. */
export async function readTicket(key: string): Promise<JiraIssue | null> {
  const issue = await factoryClient()
    .ticket(key)
    .then((read) => read.issue)
    .catch(() => null);
  if (issue) rememberTicket(issue);
  return issue;
}

export function useTicket(key: string | null): JiraIssue | null {
  useEffect(() => {
    if (key === null) return;
    void readTicket(key);
    const timer = window.setInterval(() => void readTicket(key), READ_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [key]);
  return useTickets((s) => (key === null ? null : (s.tickets[key] ?? null)));
}

/** The ticket as whoever asked for it last read it. */
export const useKnownTicket = (key: string): JiraIssue | null => useTickets((s) => s.tickets[key] ?? null);

export const knownTicket = (key: string): JiraIssue | null => useTickets.getState().tickets[key] ?? null;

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
