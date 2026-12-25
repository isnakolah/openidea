/**
 * The question that stands over the box of a task with what became of it, until it is closed and
 * both are rows of the activity. What is known comes from the record; only which one is open is kept here.
 */
import { useMemo } from "react";
import { create } from "zustand";
import type { Delivery, Member, Message, TaskComment, TaskDetail } from "@/platform/ipc";
import { mentionsOf } from "../shared/mentions";
import { onOtherProject } from "../store";
import type { PageKey } from "./activityState";

/** Words on their way to the factory, shown before it says that it has them. */
export interface Sending {
  text: string;
  atMs: number;
  about: { who: string; text: string } | null;
  /** Messages that were there before: the new one is none of them. */
  known: ReadonlySet<string>;
}

/** The reply the person posted from the exchange. */
export interface PostedReply {
  comment: string;
  text: string;
}

/** What stands over a box. `turn` stays the same while words that are sent become a message. */
export type Standing =
  | { turn: number; id: string | null; sending: Sending | null; posted: PostedReply | null }
  /** Closed, some even before the factory had them. A later question of the person's stands there again. */
  | { closed: string | null; sending: Sending | null };

type OpenStanding = Extract<Standing, { turn: number }>;

export const useStanding = create<{ pages: Readonly<Record<PageKey, Standing>> }>(() => ({ pages: {} }));
// Not kept for later: words that were on their way may have been refused by then. The record knows the rest.
onOtherProject(() => useStanding.setState({ pages: {} }));

const put = (page: PageKey, standing: Standing | undefined) =>
  useStanding.setState((s) => {
    const { [page]: _, ...rest } = s.pages;
    return { pages: standing ? { ...rest, [page]: standing } : rest };
  });

const openOf = (page: PageKey): OpenStanding | null => {
  const now = useStanding.getState().pages[page];
  return now && "turn" in now ? now : null;
};

let turns = 0;

/** Shows the words over the box at once; the turn tells `arrived` and `takenBack` which ones. */
export function sendingNow(page: PageKey, sending: Sending): number {
  const turn = ++turns;
  put(page, { turn, id: null, sending, posted: null });
  return turn;
}

/** The factory has them as this message. */
export function arrived(page: PageKey, turn: number, id: string | null): void {
  const now = openOf(page);
  if (now?.turn === turn) put(page, id === null ? undefined : { ...now, id, sending: null });
}

/** The factory did not take them. */
export function takenBack(page: PageKey, turn: number, before: Standing | undefined): void {
  if (openOf(page)?.turn === turn) put(page, before);
}

/** Shows a question of the record with its answer over the box. */
export const showExchange = (page: PageKey, id: string) =>
  put(page, { turn: ++turns, id, sending: null, posted: null });

/** Keeps the question that was found waiting: it stays with its answer. */
export function keepExchange(page: PageKey, id: string): void {
  if (openOf(page)?.id !== id) put(page, { turn: 0, id, sending: null, posted: null });
}

export function closeExchange(page: PageKey, id: string | null): void {
  const open = openOf(page);
  // The factory may have named it since `id` was read.
  put(page, { closed: open?.id ?? id, sending: open?.sending ?? null });
}

export function replyPosted(page: PageKey, posted: PostedReply): void {
  const now = openOf(page);
  if (now) put(page, { ...now, posted });
}

// ------------------------------------------------------------------------------------- what became of it

export type Stage =
  /** Somebody reads it, or writes the answer. */
  | "writing"
  /** It waits, and the reason says for what. */
  | "waiting"
  | "answered"
  | "passedOn"
  | "blocked"
  | "notDelivered";

export interface Told {
  id: string;
  /** Who has it: a member's name, or the mention as it was written. */
  who: string;
  stage: Stage;
  reason: string | null;
  answer: Message | null;
}

export interface Exchange {
  turn: number;
  /** The message, once the factory has it. */
  id: string | null;
  text: string;
  atMs: number;
  about: { who: string; text: string } | null;
  told: Told[];
  /** Nobody of the team was there to be asked. */
  unheard: boolean;
  posted: PostedReply | null;
  question: Message | null;
}

function toldOf(d: Delivery, messages: readonly Message[]): Told {
  const answer = d.answer === null ? null : (messages.find((m) => m.id === d.answer) ?? null);
  const stage: Stage =
    d.state === "queued"
      ? d.reason
        ? "waiting"
        : "writing"
      : d.state === "pickedUp" || (d.state === "answered" && d.answer !== null && !answer)
        ? "writing"
        : d.state === "answered" || d.state === "passedOn" || d.state === "blocked"
          ? d.state
          : "notDelivered";
  return { id: d.id, who: d.member ?? d.to, stage, reason: d.reason, answer };
}

const asks = (m: Message) => m.deliveries.filter((d) => d.state !== "forInformation");

/** Whether the person wrote it in the chat of the task. What they said elsewhere is shown there. */
function isAsked(m: Message, comments: readonly TaskComment[]): boolean {
  const place = m.about?.place;
  return (
    m.author === "You" &&
    m.decision === null &&
    asks(m).length > 0 &&
    place !== "overview" &&
    place !== "health" &&
    !comments.some((c) => c.requests.includes(m.id))
  );
}

/** The person's last question, while its answer is not there yet. */
export function waitingIn({ messages, comments }: Pick<TaskDetail, "messages" | "comments">): Message | null {
  const last = messages.findLast((m) => isAsked(m, comments ?? []));
  return last && asks(last).some((d) => d.state === "queued" || d.state === "pickedUp") ? last : null;
}

/** Whom words that are only on their way will ask. */
function toldSoon(text: string, members: readonly Member[]): Told[] {
  const named = mentionsOf(text).filter((name) => isMember(name, members));
  const lead = members.some((m) => m.role === "lead" && m.state !== "gone");
  const all = named.length ? named : lead ? ["Lead"] : [];
  return all.map((who) => ({ id: `soon:${who}`, who, stage: "writing", reason: null, answer: null }));
}

/**
 * Whether a mention is one of the team who can be asked: by name, or by role ("Builder" for
 * Builder-1). The Committer has no conversation, so the Lead gets what is for it.
 */
export function isMember(name: string, members: readonly Member[]): boolean {
  const said = name.toLowerCase();
  return members.some(
    (m) => m.state !== "gone" && m.role !== "committer" && (m.name.toLowerCase() === said || m.role === said),
  );
}

const isSent = (m: Message, { text, known }: Sending) => m.author === "You" && m.text === text && !known.has(m.id);

/** What stands over the box: the one that is open, else a question that still waits for its answer. */
export function exchangeOf(
  detail: Pick<TaskDetail, "messages" | "comments">,
  standing: Standing | undefined,
  members: readonly Member[],
): Exchange | null {
  const { messages } = detail;
  const open = standing && "turn" in standing ? standing : null;
  const sending = open?.sending ?? null;
  let question: Message | null | undefined;
  if (sending) question = messages.findLast((m) => isSent(m, sending));
  else if (open) question = messages.find((m) => m.id === open.id);
  else {
    question = waitingIn(detail);
    if (question && standing && "closed" in standing) {
      const { closed, sending: gone } = standing;
      if (question.id === closed || (gone && isSent(question, gone))) return null;
    }
  }
  const turn = open?.turn ?? 0;
  const posted = open?.posted ?? null;
  if (question) {
    const told = asks(question).map((d) => toldOf(d, messages));
    const quote = question.about?.quote;
    return {
      turn,
      id: question.id,
      text: question.text,
      atMs: question.atMs,
      about: quote ? { who: quote.label, text: quote.text } : null,
      told,
      unheard: told.length === 0,
      posted,
      question,
    };
  }
  if (!sending) return null;
  const told = toldSoon(sending.text, members);
  const { text, atMs, about } = sending;
  return { turn, id: null, text, atMs, about, told, unheard: false, posted, question: null };
}

/** The messages an exchange shows, which are no rows of the activity meanwhile. */
export const shownIn = (exchange: Exchange | null): string[] =>
  exchange
    ? [exchange.id, ...exchange.told.map((t) => t.answer?.id)].filter((id): id is string => typeof id === "string")
    : [];

/**
 * The messages the open chat of a page shows: the activity leaves them to it. Read from the same record in
 * the same moment, so a message is never drawn in both. The set is another one only when its messages are.
 */
export function useShownInChat(page: PageKey, detail: TaskDetail | null): ReadonlySet<string> {
  const standing = useStanding((s) => s.pages[page]);
  const ids = detail ? shownIn(exchangeOf(detail, standing, [])).join(" ") : "";
  return useMemo(() => new Set(ids ? ids.split(" ") : []), [ids]);
}

// ------------------------------------------------------------------------------------- the reply it drafted

export interface DraftedReply {
  comment: TaskComment;
  /** The team's words, or the person's once they are posted. */
  text: string;
  posted: boolean;
}

/** The reply to somebody outside that the team drafted for this question. */
export function draftedIn(exchange: Exchange, comments: readonly TaskComment[]): DraftedReply | null {
  const { question, posted } = exchange;
  if (!question) return null;
  if (posted) {
    const comment = comments.find((c) => c.id === posted.comment);
    // Taken back again, it is not posted any more.
    if (comment?.replies.some((r) => r.own && (r.atMs ?? Infinity) >= question.atMs))
      return { comment, text: posted.text, posted: true };
  }
  const of = question.about?.of;
  const comment = comments.find(
    ({ id, draft, requests }) =>
      draft && draft.by !== "You" && draft.atMs >= question.atMs && (id === of || requests.includes(question.id)),
  );
  return comment ? { comment, text: comment.draft!.text, posted: false } : null;
}
