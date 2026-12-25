/**
 * What was done for a ticket in Git and on its pull requests, however long ago: read while somebody looks at it, and
 * what the board already knows of it stands there until then.
 */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type {
  AdoThread,
  TaskDetail,
  TicketWork,
  TicketWorkHistory,
  WorkCommit,
  WorkHost,
  WorkPullRequest,
} from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { usePaneShown } from "@/ui/paneShown";
import { factoryClient } from "../client";
import { inProject, useInProject } from "../shared/inProject";
import { openWork, workOn } from "../shared/ticketWork";
import { useFactory } from "../store";
import { code, icon, nameOf, requestIs, type HistoryPart, type Ranked, type RequestStep } from "./historyLines";
import { onReadAgain } from "./jira";
import { YOU } from "./jiraHistory";
import { cardOf, keyOf, type PageOf } from "./pageOf";
import { jiraTime, peoplesThreads } from "./ticketModel";

/** It costs a look through all of Git and some requests: less often than what Jira tells. */
const KEPT_MS = 5 * 60_000;
const LOOK_MS = 60_000;

interface Read {
  /** As read last; it stays when it can't be read later. */
  history: TicketWorkHistory | null;
  failed: boolean;
  atMs: number;
}

/** By the project and the key. */
const useWorks = create<{ reads: Readonly<Record<string, Read>> }>(() => ({ reads: {} }));
const reading = new Set<string>();

async function refresh(key: string, again = false): Promise<void> {
  const at = inProject(key);
  const last = useWorks.getState().reads[at];
  if (reading.has(at) || (!again && last && Date.now() - last.atMs < KEPT_MS)) return;
  reading.add(at);
  let read: Read;
  try {
    const history = await factoryClient().ticketWorkHistory(key, again);
    read = { history, failed: history.missing !== null, atMs: Date.now() };
    // A pull request that can't be read now is not gone.
    if (read.failed && last?.history?.pullRequests.length && !history.pullRequests.length)
      read.history = { ...history, pullRequests: last.history.pullRequests };
  } catch {
    read = { history: last?.history ?? null, failed: true, atMs: Date.now() };
  }
  reading.delete(at);
  useWorks.setState((s) => ({ reads: { ...s.reads, [at]: read } }));
}

/** Reads it anew, also what is settled, where somebody has looked at it. */
export const readWorkAgain = (key: string) => void (useWorks.getState().reads[inProject(key)] && refresh(key, true));
onReadAgain(readWorkAgain);

/** `null` until it was read, and where it never could be. */
export function useWorkHistory(key: string | null): TicketWorkHistory | null {
  const seen = usePaneShown();
  const at = useInProject(key);
  useEffect(() => {
    if (key === null || !seen) return;
    void refresh(key);
    const timer = window.setInterval(() => void refresh(key), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [key, at, seen]);
  return useWorks((s) => (at === null ? null : (s.reads[at]?.history ?? null)));
}

/** Whether a part of it could not be read the last time. Reads nothing itself. */
export function useWorkMissing(key: string | null): boolean {
  const at = useInProject(key);
  return useWorks((s) => at !== null && (s.reads[at]?.failed ?? false));
}

export function forgetWorkHistory(): void {
  reading.clear();
  useWorks.setState({ reads: {} });
}

// ------------------------------------------------------------------------------------- its lines

const showCommit = (commit: string) => () => void executeAction("vcs.showCommit", commit);
const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** The commits of one day on one branch are one line, which opens to each of them. */
function commitLines(commits: readonly WorkCommit[]): Ranked[] {
  const groups = new Map<string, WorkCommit[]>();
  for (const c of commits) {
    const at = `${midnight(c.atMs)}:${c.branch ?? ""}`;
    groups.set(at, [...(groups.get(at) ?? []), c]);
  }
  return [...groups].map(([at, all]): Ranked => {
    const [newest] = all;
    const nameOfCommit = (c: WorkCommit) => (c.own ? tx(YOU) : c.who);
    const names = [...new Set(all.map(nameOfCommit).filter(Boolean))];
    const line = {
      id: `commits:${at}`,
      atMs: newest!.atMs,
      kind: "code" as const,
      who: names.join(t("factory.comma")),
      ...(names.length > 1 && { by: names }),
      icon: icon("toolwindow-commit"),
      rank: 4,
    };
    if (all.length === 1)
      return {
        ...line,
        text: tx`Commit **${newest!.subject}**`,
        ...(newest!.branch && { detail: newest!.branch }),
        open: showCommit(newest!.commit),
      };
    const count = t("factory.history.commits", { count: all.length });
    const parts = all.map((c): HistoryPart => ({
      id: c.commit,
      atMs: c.atMs,
      text: `**${c.subject}** ${code(c.commit.slice(0, 7))}`,
      ...(names.length > 1 && { who: nameOfCommit(c) }),
      open: showCommit(c.commit),
    }));
    const { branch } = newest!;
    return { ...line, ...(branch ? { text: tx`${count} on ${code(branch)}`, brief: count } : { text: count }), parts };
  });
}

const VOTES: Readonly<Record<number, RequestStep>> = {
  10: "approved",
  5: "approvedWithNotes",
  0: "voteTakenBack",
  [-5]: "changesAsked",
  [-10]: "rejected",
};

/** `told`: the task's own record says already when it was opened and merged. */
function requestLines({ pr, votes, host, mergedBy }: WorkPullRequest, me: string | null, told: boolean): Ranked[] {
  const name = (who: string) => nameOf(who === me ? YOU : who);
  const line = (step: RequestStep, atMs: number | null, who: string, into?: string): Ranked[] =>
    atMs === null
      ? []
      : [
          {
            id: `request:${pr.id}:${step}:${atMs}`,
            atMs,
            kind: "pullRequest",
            who,
            icon: icon(step === "merged" ? "git-merge" : "toolwindow-pull-requests"),
            ...requestIs(pr.id, step, into),
            detail: pr.title,
            open: () => void openExternalUrl(pr.webUrl),
            rank: step === "opened" || step === "draft" ? 6 : 7,
          },
        ];
  const closed = jiraTime(pr.closedAt);
  return [
    ...(told ? [] : line(pr.isDraft ? "draft" : "opened", jiraTime(pr.createdAt), name(pr.author.displayName))),
    ...votes.flatMap((v) => (VOTES[v.vote] ? line(VOTES[v.vote]!, v.atMs, name(v.who)) : [])),
    ...(told || pr.status !== "completed"
      ? []
      : line("merged", closed, mergedBy ? name(mergedBy) : "", pr.targetBranch)),
    ...(told || pr.status !== "abandoned" ? [] : line(host === "gitHub" ? "closed" : "abandoned", closed, "")),
  ];
}

/** What the board knows of the work before, or without, its history: each with when it was last worked on. */
function knownLines(work: readonly TicketWork[], history: TicketWorkHistory | null): Ranked[] {
  return work.flatMap((w): Ranked[] => {
    const line = {
      id: `work:${w.id}`,
      atMs: w.atMs,
      who: w.who ?? "",
      rank: 4,
      ...((w.kind !== "pullRequest" || w.url) && { open: () => openWork(w) }),
    };
    switch (w.kind) {
      case "conversation":
        return [{ ...line, kind: "code", icon: icon("toolwindow-agents"), text: tx`Conversation **${w.title}**` }];
      case "commits": {
        if (history?.commits.length) return [];
        const count = t("factory.history.commits", { count: w.count });
        return [{ ...line, kind: "code", icon: icon("toolwindow-commit"), text: count, detail: w.title }];
      }
      case "pullRequest": {
        if (history?.pullRequests.some((p) => String(p.pr.id) === w.target)) return [];
        const step = w.state === "merged" || w.state === "abandoned" || w.state === "draft" ? w.state : "opened";
        const sign = icon(step === "merged" ? "git-merge" : "toolwindow-pull-requests");
        return [{ ...line, kind: "pullRequest", icon: sign, ...requestIs(w.target, step), detail: w.title }];
      }
      default:
        // Nobody wrote down when a branch was made; its commits say when it was worked on.
        return [];
    }
  });
}

/** What the task's own record tells of the same commits. */
const isOnSheet = ({ sheet, candidates }: TaskDetail, c: WorkCommit) =>
  !!sheet?.commits.some((s) => c.commit.startsWith(s.commit) || s.subject === c.subject) ||
  candidates.some((k) => k.commit !== "" && c.commit.startsWith(k.commit));

export function workLines(
  detail: TaskDetail | null,
  work: readonly TicketWork[],
  history: TicketWorkHistory | null,
): Ranked[] {
  const own = detail?.card.pullRequest?.id;
  const commits = (history?.commits ?? []).filter((c) => !detail || !isOnSheet(detail, c));
  return [
    ...knownLines(work, history),
    ...commitLines(commits),
    ...(history?.pullRequests ?? []).flatMap((p) => requestLines(p, history!.me, p.pr.id === own)),
  ];
}

const NO_LINES: readonly Ranked[] = [];

/** The lines of all work for the page's ticket. */
export function useWorkLines(page: PageOf): readonly Ranked[] {
  const key = keyOf(page);
  const history = useWorkHistory(key);
  const work = useFactory((s) => (key ? workOn(s.factory, key) : null));
  const detail = page.kind === "ticket" ? null : page.detail;
  return useMemo(() => (key ? workLines(detail, work ?? [], history) : NO_LINES), [key, detail, work, history]);
}

/** What people wrote on the ticket's pull requests; the task's own has its comments on the task. */
export function threadsOf(
  page: PageOf,
  history: TicketWorkHistory | null,
): { pr: number; host: WorkHost; thread: AdoThread }[] {
  const own = page.kind === "ticket" ? null : cardOf(page)?.pullRequest?.id;
  return (history?.pullRequests ?? [])
    .filter((p) => p.pr.id !== own)
    .flatMap((p) => peoplesThreads(p.threads).map((thread) => ({ pr: p.pr.id, host: p.host, thread })));
}
