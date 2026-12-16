/** What the pull request cards ask the user, for the queue above the message box. */
import { tx } from "@/platform/i18n";
import type { ChatCardAsks } from "@/workbench/contributions";
import { reviewThreadData } from "./model";

/** The cards' own buttons: `workflow.card.<kind>.<id>`. */
export const POST_ACTION = "post";
export const POST_AND_RESOLVE_ACTION = "postAndResolve";
/** Agent buttons the review thread card draws itself. */
export const THREAD_ACTIONS = [POST_ACTION, POST_AND_RESOLVE_ACTION, "openInPr", "openAtLine"] as const;

const dataOf = (data: unknown) => (typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {});

export const prDraftAsks: ChatCardAsks = (card) =>
  card.state === "active" && typeof dataOf(card.data).title === "string"
    ? { title: tx("Create this pull request?"), parts: ["create"] }
    : null;

export const reviewSendAsks: ChatCardAsks = (card) =>
  card.state === "active" ? { title: tx("Send your review?"), parts: ["send"] } : null;

/** Only a card with a reply to post asks; without one it points at the thread. */
export const reviewThreadAsks: ChatCardAsks = (card) => {
  const { pr, threadId, suggestedReply } = reviewThreadData(card);
  if (card.state !== "active" || !pr || !threadId || !suggestedReply) return null;
  return {
    title: tx("Reply to this comment?"),
    parts: [`${pr}\n${threadId}\n${suggestedReply}`],
  };
};
