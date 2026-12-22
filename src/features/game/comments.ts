/** Comments the person pins on the picture: drafts here, sent together as one request. */
import { create } from "zustand";
import { notifications } from "@/workbench/contributions";
import { tx } from "@/platform/i18n";
import type { DraftPin } from "./pins";
import { toRequest } from "./pins";
import { act, errorText, usePlace } from "./source";

/** An answer to a pinned comment that was not sent yet. */
export interface DraftReply {
  /** The comment's message. */
  to: string;
  text: string;
}

interface CommentsState {
  /** A click on the picture pins a comment. */
  pinning: boolean;
  drafts: readonly DraftPin[];
  replies: readonly DraftReply[];
  /** The draft whose text is being written, or the pin that is marked. */
  selected: string | null;
  editing: boolean;
  sending: boolean;
}

export const useComments = create<CommentsState>(() => ({
  pinning: false,
  drafts: [],
  replies: [],
  selected: null,
  editing: false,
  sending: false,
}));

export function addDraft(draft: Omit<DraftPin, "id" | "text">): string {
  const id = crypto.randomUUID();
  useComments.setState((s) => ({
    drafts: [...withoutEmpty(s.drafts), { ...draft, id, text: "" }],
    selected: id,
    editing: true,
  }));
  return id;
}

const withoutEmpty = (drafts: readonly DraftPin[]) => drafts.filter((d) => d.text.trim());

export const changeDraft = (id: string, change: Partial<DraftPin>) =>
  useComments.setState((s) => ({ drafts: s.drafts.map((d) => (d.id === id ? { ...d, ...change } : d)) }));

export const removeDraft = (id: string) =>
  useComments.setState((s) => ({
    drafts: s.drafts.filter((d) => d.id !== id),
    ...(s.selected === id && { selected: null, editing: false }),
  }));

/** Ends the writing; a draft without words goes. */
export const keepDraft = () => useComments.setState((s) => ({ drafts: withoutEmpty(s.drafts), editing: false }));

export const setReply = (to: string, text: string | null) =>
  useComments.setState((s) => ({
    replies: [...s.replies.filter((r) => r.to !== to), ...(text === null ? [] : [{ to, text }])],
  }));

export const draftCount = (s: Pick<CommentsState, "drafts" | "replies">) =>
  withoutEmpty(s.drafts).length + s.replies.filter((r) => r.text.trim()).length;

/** Sends every draft: the pins as one request, so whoever builds reads them together. */
export async function sendDrafts(): Promise<void> {
  const { task } = usePlace.getState();
  const { drafts, replies, sending } = useComments.getState();
  if (task === null || sending || draftCount({ drafts, replies }) === 0) return;
  useComments.setState({ sending: true });
  try {
    const pins = toRequest(withoutEmpty(drafts));
    if (pins.length) await act({ type: "sendPins", task, pins });
    // What was sent is gone from the drafts even if a reply fails.
    useComments.setState({ drafts: [], selected: null, editing: false });
    for (const { to, text } of replies) {
      // oxlint-disable-next-line no-await-in-loop -- the replies keep their order
      if (text.trim()) await act({ type: "post", task, text: text.trim(), replyTo: to, proof: [], pin: null });
      setReply(to, null);
    }
    useComments.setState({ pinning: false });
  } catch (e) {
    notifications().notify({ level: "error", title: tx("The comments were not sent"), body: errorText(e) });
  } finally {
    useComments.setState({ sending: false });
  }
}
