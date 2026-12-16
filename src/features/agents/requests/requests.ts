/**
 * Everything a chat asks the user, as one queue: permissions, questions, forms, what other
 * features ask about a tool call, and workflow cards. The dock above the message box shows them
 * one at a time (`RequestDock`).
 */
import type { AgentEntry, AgentTask, WorkflowCard } from "@/bindings";
import { tx } from "@/platform/i18n";
import type { AgentSideAsk } from "@/workbench/contributions";
import { permissionDetails, permissionResult, type PermissionEntry } from "../permission";
import { cardState } from "./cardAnswers";

export type QuestionEntry = Extract<AgentEntry, { type: "question" }>;

export type RequestSource =
  | { type: "permission"; entry: PermissionEntry }
  | { type: "question"; entry: QuestionEntry }
  | { type: "card"; card: WorkflowCard }
  | { type: "ask"; ask: AgentSideAsk };

export interface ChatRequest {
  id: string;
  /** Translated; its line in the queue. */
  title: string;
  /** The agent is paused until it is answered. */
  blocking: boolean;
  open: boolean;
  /** What was answered, once it was. */
  answer: string | null;
  /** It can be asked again. */
  changeable: boolean;
  source: RequestSource;
}

const firstLine = (text: string) =>
  text
    .split("\n")
    .find((l) => l.trim())
    ?.trim() ?? "";

export const entryRequestId = (entry: PermissionEntry | QuestionEntry) => `${entry.type}:${entry.id}`;
export const cardRequestId = (card: string) => `card:${card}`;

function permissionTitle(entry: PermissionEntry, provider: string): string {
  if (entry.questions?.length) return firstLine(entry.questions[0]!.question) || entry.title;
  if (entry.form) return firstLine(entry.title) || tx("Form");
  const { command, detail } = permissionDetails(entry, provider);
  return command ? tx`Run ${firstLine(command)}` : firstLine(detail);
}

/** A question's answers as one line; the question it repeats is left out. */
function questionAnswer(entry: QuestionEntry): string | null {
  const chosen = entry.chosen;
  if (!chosen) return null;
  if (chosen === "Skipped") return tx("Skipped");
  const single = entry.questions.length === 1 ? `${entry.questions[0]!.question}: ` : "";
  return single && chosen.startsWith(single) ? chosen.slice(single.length) : chosen;
}

/** Every request of the conversation and its state, in the order they arrived. */
export function chatRequests(
  task: Pick<AgentTask, "id" | "queue" | "workflow">,
  entries: readonly AgentEntry[],
  asks: readonly AgentSideAsk[],
  provider: string,
): ChatRequest[] {
  const facts = {
    id: task.id,
    queue: task.queue ?? [],
    ticketKey: task.workflow?.ticketKey ?? null,
  };
  const requests: ChatRequest[] = [];
  for (const entry of entries) {
    if (entry.type === "permission")
      requests.push({
        id: entryRequestId(entry),
        title: permissionTitle(entry, provider),
        blocking: true,
        open: !entry.chosen,
        answer: entry.chosen ? (permissionResult(entry).label ?? null) : null,
        changeable: false,
        source: { type: "permission", entry },
      });
    else if (entry.type === "question")
      requests.push({
        id: entryRequestId(entry),
        title: firstLine(entry.questions[0]?.question ?? "") || entry.title,
        blocking: false,
        open: !entry.chosen,
        answer: questionAnswer(entry),
        changeable: false,
        source: { type: "question", entry },
      });
    else if (entry.type === "card") {
      const state = cardState(entry.card, facts, entries);
      if (!state.request && state.answer === null) continue;
      requests.push({
        id: cardRequestId(entry.card.id),
        title: state.request?.title ?? entry.card.title ?? "",
        blocking: false,
        open: state.open,
        answer: state.answer,
        changeable: state.changeable,
        source: { type: "card", card: entry.card },
      });
    }
  }
  for (const ask of asks)
    requests.push({
      id: `ask:${ask.id}`,
      title: ask.title,
      blocking: true,
      open: true,
      answer: null,
      changeable: false,
      source: { type: "ask", ask },
    });
  return requests;
}

/**
 * The order the waiting requests come up in after `current`: those the agent is paused for, then
 * the ones that arrived after it, then the rest. One that jumped the queue gives way to the oldest.
 */
export function waitingAfter(requests: readonly ChatRequest[], current: string | null): ChatRequest[] {
  const found = requests.findIndex((r) => r.id === current);
  const at = found >= 0 && requests[found]!.blocking ? -1 : found;
  const around = [...requests.slice(at + 1), ...requests.slice(0, at + 1)].filter((r) => r.open && r.id !== current);
  return [...around.filter((r) => r.blocking), ...around.filter((r) => !r.blocking)];
}

/** The request to show once `after` was answered. */
export function nextRequest(requests: readonly ChatRequest[], after: string | null): ChatRequest | null {
  return waitingAfter(requests, after)[0] ?? null;
}
