/** Inline ask (⌥⌘I): a question about the selected lines, sent to a session or a new task. */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";

export interface AskContext {
  path: string;
  /** 1-based, inclusive. */
  lines: { from: number; to: number };
  /** The problems the editor shows on those lines, as "error: message"; they go to the agent untranslated. */
  problems: string[];
  /** Where the popup opens: under the selection, in window coordinates. */
  anchor: { x: number; y: number };
}

interface InlineAskState {
  context: AskContext | null;
  /** Text to start with (Ask Agent to Fix fills it). */
  initial: string;
  open: (context: AskContext, initial?: string) => void;
  close: () => void;
}

export const useInlineAsk = create<InlineAskState>((set) => ({
  context: null,
  initial: "",
  open: (context, initial = "") => set({ context, initial }),
  close: () => set({ context: null, initial: "" }),
}));

/** The message the agent gets: the question, then the reference and the problems it is about. */
export function askMessage(question: string, reference: string | null, problems: readonly string[]): string {
  const parts = [question.trim()];
  if (reference) parts.push(reference);
  if (problems.length) parts.push(["Problems on these lines:", ...problems.map((p) => `- ${p}`)].join("\n"));
  return parts.filter(Boolean).join("\n\n");
}

const LIVE = new Set<AgentTask["status"]>(["starting", "running", "needsInput", "ready"]);

/**
 * The sessions a question can go to, best first: the one docked in the Agent panel, then the
 * live sessions working in the folder of `path`, newest first. Archived and failed ones are left out.
 */
export function askTargets(tasks: readonly AgentTask[], docked: string | null, path: string): AgentTask[] {
  const live = tasks.filter((t) => LIVE.has(t.status));
  const inFolder = (t: AgentTask) => !!t.cwd && (path === t.cwd || path.startsWith(`${t.cwd}/`));
  const rank = (t: AgentTask) => (t.id === docked ? 0 : inFolder(t) ? 1 : 2);
  return [...live].sort((a, b) => rank(a) - rank(b) || (b.updatedMs ?? 0) - (a.updatedMs ?? 0));
}
