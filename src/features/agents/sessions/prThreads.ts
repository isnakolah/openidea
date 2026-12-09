/**
 * The open threads of the sessions' Azure DevOps pull requests, for the PR chip of Sessions'
 * rows, the details pane's Open thread link and the ticket tab. Read when Sessions opens (and
 * when a session's pull request is first seen); kept between opens.
 */
import { create } from "zustand";
import type { AdoThread, AgentTask, PrRef } from "@/bindings";
import { call, commands } from "@/platform/ipc";

export interface PrThreadsInfo {
  open: number;
  /** The first open thread people wrote on a file, else the first open one. */
  first: { id: number; url: string; path: string | null; line: number | null } | null;
}

export const usePrThreads = create<{ byPr: ReadonlyMap<string, PrThreadsInfo> }>(() => ({ byPr: new Map() }));

export const prThreadsKey = (pr: PrRef) => `${pr.url || pr.provider}#${pr.id}`;

const isOpen = (t: AdoThread) => !t.system && (t.status === "active" || t.status === "pending");

/** How many threads are open and which one to point at. */
export function summarizeThreads(threads: readonly AdoThread[]): PrThreadsInfo {
  const open = threads.filter(isOpen);
  const first = open.find((t) => t.anchor) ?? open[0];
  const line = first?.anchor?.right?.line ?? first?.anchor?.left?.line ?? null;
  return {
    open: open.length,
    first: first ? { id: first.id, url: first.webUrl, path: first.anchor?.path ?? null, line } : null,
  };
}

/** The cached open threads of `task`'s pull request. */
export function usePrThreadsOf(pr: PrRef | null | undefined): PrThreadsInfo | null {
  return usePrThreads((s) => (pr ? (s.byPr.get(prThreadsKey(pr)) ?? null) : null));
}

/** Reads again the open threads of every session's Azure DevOps pull request; failures keep the cached count. */
export async function refreshPrThreads(tasks: Iterable<AgentTask>): Promise<void> {
  const seen = new Map<string, { pr: PrRef; repo: string }>();
  for (const t of tasks) {
    const pr = t.workflow?.pr;
    const id = pr ? Number(pr.id) : NaN;
    if (!pr || pr.provider !== "azureDevOps" || !Number.isInteger(id)) continue;
    seen.set(prThreadsKey(pr), { pr, repo: t.cwd });
  }
  await Promise.all(
    [...seen].map(async ([key, { pr, repo }]) => {
      try {
        const threads = await call(commands.adoPrThreads(repo, Number(pr.id), null));
        usePrThreads.setState((s) => ({ byPr: new Map(s.byPr).set(key, summarizeThreads(threads)) }));
      } catch {
        // Not signed in or offline: the chip shows what it knew, or no count.
      }
    }),
  );
}
