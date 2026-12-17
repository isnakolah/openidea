/**
 * Sessions' open state, and where each session's work stands (its worktree, unmerged commits
 * and uncommitted files), read from git when Sessions opens and as sessions change.
 */
import { useEffect } from "react";
import { create } from "zustand";
import type { AgentWorkStatus } from "@/bindings";
import { call, commands } from "@/platform/ipc";
import { openHome, releaseRemovedSession, useAgents } from "../store";
import { isRemoved } from "./sessionsModel";
import type { SessionsGrouping, TagFilter } from "./workflowModel";

interface SessionsUi {
  open: boolean;
  /** The row to select as it opens: a task id, or null for the default. */
  select: string | null;
  /** Each session's work, by task id. */
  status: ReadonlyMap<string, AgentWorkStatus>;
  /** In a project with a workflow: sessions by ticket or by status, and which tag they show. */
  grouping: SessionsGrouping;
  tag: TagFilter;
}

export const useSessionsUi = create<SessionsUi>(() => ({
  open: false,
  select: null,
  status: new Map(),
  grouping: "ticket",
  tag: "all",
}));

export const openSessions = (select: string | null = null) => useSessionsUi.setState({ open: true, select });

export const closeSessions = () => useSessionsUi.setState({ open: false, select: null });

/** ⇧⌘I: opens Sessions; pressed again while it is open, the full New Task page with the same draft. */
export function newSession() {
  if (!useSessionsUi.getState().open) return openSessions();
  closeSessions();
  openHome();
}

/** ⌥⇧N: opens or closes Sessions. */
export const toggleSessions = () => (useSessionsUi.getState().open ? closeSessions() : openSessions());

let inFlight: Promise<void> | null = null;
let again = false;

/** Reads every live session's work status; overlapping calls fold into one more read. */
export function refreshWorkStatus(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  const ids = [...useAgents.getState().tasks.values()].filter((t) => t.status !== "archived").map((t) => t.id);
  inFlight = Promise.resolve()
    .then(() => (ids.length ? call(commands.agentWorkStatus(ids)) : []))
    .then((list) => {
      const before = useSessionsUi.getState().status;
      useSessionsUi.setState({ status: new Map(list.map((s) => [s.task, s])) });
      const tasks = useAgents.getState().tasks;
      for (const status of list) {
        const task = tasks.get(status.task);
        // Only as it goes: a session opened again after its worktree went stays open.
        if (task && isRemoved(task, status) && !isRemoved(task, before.get(status.task)))
          releaseRemovedSession(task.id);
      }
    })
    .catch(() => {})
    .finally(() => {
      inFlight = null;
      if (again) {
        again = false;
        void refreshWorkStatus();
      }
    });
  return inFlight;
}

/** What changes a session's work: its status, branch or folder, and its last activity. */
const workKey = () =>
  [...useAgents.getState().tasks.values()]
    .map((t) => `${t.id}:${t.status}:${t.branch ?? ""}:${t.cwd}:${t.updatedMs ?? 0}`)
    .join("|");

/** At most one read per interval while sessions stream, so a running one still updates. */
const REFRESH_MS = 3000;

/** Keeps the work status fresh while mounted: now, and soon after sessions change. */
export function useWorkStatusSync() {
  useEffect(() => {
    void refreshWorkStatus();
    let key = workKey();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useAgents.subscribe(() => {
      const next = workKey();
      if (next === key) return;
      key = next;
      timer ??= setTimeout(() => {
        timer = undefined;
        void refreshWorkStatus();
      }, REFRESH_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);
}

export const useWorkStatus = (task: string | null | undefined) =>
  useSessionsUi((s) => (task ? s.status.get(task) : undefined));
