/**
 * Suggested replies to Azure DevOps threads, by pull request and thread. The agent fills them
 * through the hidden action `azureDevOps.thread.setDraft`; the user edits one in the thread's
 * "Suggested reply" box and posts it, or discards it. Nothing here is ever sent on its own.
 */
import { create } from "zustand";
import { prReplyDraftKey, usePrReplyDrafts } from "@/workbench/contributions";

export interface ThreadDraft {
  text: string;
  /** Who wrote the text last: the agent's suggestion, or the user's edit of it. */
  by: "agent" | "user";
}

export const useThreadDrafts = create<{ drafts: ReadonlyMap<string, ThreadDraft> }>(() => ({ drafts: new Map() }));

export const draftKey = (pr: number, thread: number) => prReplyDraftKey(pr, thread);

export function setDraft(pr: number, thread: number, text: string, by: ThreadDraft["by"]) {
  useThreadDrafts.setState((s) => {
    const drafts = new Map(s.drafts);
    if (text) drafts.set(draftKey(pr, thread), { text, by });
    else drafts.delete(draftKey(pr, thread));
    return { drafts };
  });
}

/** Keeps the workbench's list of drafted threads (Sessions' "reply drafted") up to date; returns the stop. */
export function publishReplyDrafts(): () => void {
  const sync = (drafts: ReadonlyMap<string, ThreadDraft>) =>
    // `draftKey` and `prReplyDraftKey` are the same `<pr>:<thread>`.
    usePrReplyDrafts.setState({ drafted: new Set(drafts.keys()) });
  sync(useThreadDrafts.getState().drafts);
  const off = useThreadDrafts.subscribe((s, prev) => {
    if (s.drafts !== prev.drafts) sync(s.drafts);
  });
  return () => {
    off();
    usePrReplyDrafts.setState({ drafted: new Set() });
  };
}

export function clearDraft(pr: number, thread: number) {
  setDraft(pr, thread, "", "user");
}

/** What `azureDevOps.thread.setDraft` takes: the pull request (the current branch's when left out). */
export interface SetDraftArgs {
  pr?: number;
  thread: number;
  text: string;
}

export function isSetDraftArgs(arg: unknown): arg is SetDraftArgs {
  if (!arg || typeof arg !== "object") return false;
  const a = arg as Record<string, unknown>;
  return (
    typeof a.thread === "number" &&
    typeof a.text === "string" &&
    (a.pr === undefined || a.pr === null || typeof a.pr === "number")
  );
}
