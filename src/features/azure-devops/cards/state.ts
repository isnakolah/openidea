/**
 * What the user changed on a card before pressing its button (the PR draft's title and sections,
 * a review's comments and vote), by session and card. The card's own data stays the agent's;
 * a button sends these edits. An agent update of the card keeps the edits unless the user had none.
 */
import { create } from "zustand";
import type { CardLineComment, CardSection } from "@/platform/ipc";

export interface DraftEdits {
  title: string;
  sections: CardSection[];
  moveToReview: boolean;
}

export interface ReviewEdits {
  overall: string;
  comments: CardLineComment[];
  vote: number | null;
}

interface CardEdits {
  drafts: ReadonlyMap<string, DraftEdits>;
  reviews: ReadonlyMap<string, ReviewEdits>;
  /** Cards whose button is running. */
  busy: ReadonlySet<string>;
}

export const useCardEdits = create<CardEdits>(() => ({ drafts: new Map(), reviews: new Map(), busy: new Set() }));

export const cardKey = (task: string, card: string) => `${task}\0${card}`;

export function setDraftEdits(key: string, edits: DraftEdits) {
  useCardEdits.setState((s) => ({ drafts: new Map(s.drafts).set(key, edits) }));
}

export function setReviewEdits(key: string, edits: ReviewEdits) {
  useCardEdits.setState((s) => ({ reviews: new Map(s.reviews).set(key, edits) }));
}

export function setBusy(key: string, busy: boolean) {
  useCardEdits.setState((s) => {
    const next = new Set(s.busy);
    if (busy) next.add(key);
    else next.delete(key);
    return { busy: next };
  });
}
