/** A task's activity as rows: what was said, what changed its state, what people wrote outside, what waits. */
import type { Decision, Message, TaskComment, TaskDetail, TaskState } from "@/platform/ipc";
import { isEvent } from "../shared/Message";
import { mentionsOf } from "../shared/mentions";
import { stateWord } from "../shared/ui";

export type StreamRow = { id: string; atMs: number } &
  /** `note`: what else the line that recorded the move says. */
  (
    | { type: "status"; state: TaskState; note?: string }
    | { type: "message"; message: Message }
    | { type: "event"; message: Message }
    | { type: "question"; decision: Decision }
    | { type: "cleanup"; freedBytes: number }
    | { type: "comment"; comment: TaskComment }
  );

export type StreamFilter = "all" | "you" | "comments" | "team" | "changes";

/** Two records of one moment: the line the factory writes when a task moves, and the move itself. */
const SAME_MS = 2_000;

/** What brought the task to a state stands before the line that says so. */
const rank = (row: StreamRow) =>
  row.type === "status" ? 1 : row.type === "message" && ["handoff", "result"].includes(row.message.kind) ? 0 : 2;

/** The task's questions, each once; the factory's own copy is the newer one. */
export function questionsOf(detail: TaskDetail, all: readonly Decision[]): Decision[] {
  const mine = all.filter((d) => d.task === detail.card.id);
  return [...mine, ...detail.decisions.filter((d) => !mine.some((o) => o.id === d.id))];
}

const MOVE = /^\*\*(?:Moved|Back) to ([\w ]+)\*\*(?: · (.+))?$/;
const STATES: readonly TaskState[] = ["planned", "building", "testing", "review", "done"];

/** "**Moved to Testing**": a line that says nothing but the state the task came to. */
function moveIn(m: Message): { id: string; atMs: number; state: TaskState; note?: string } | null {
  const [, word, note] = (isEvent(m) && MOVE.exec(m.text)) || [];
  const state = STATES.find((s) => stateWord(s).toLowerCase() === word?.toLowerCase());
  return state ? { id: m.id, atMs: m.atMs, state, ...(note && { note }) } : null;
}

function statusRows({ card, moves, messages }: TaskDetail): StreamRow[] {
  const recorded = moves?.map((m, i) => ({ ...m, id: `status-${i}` }));
  // Waiting for the person is said by the question itself.
  const shown = (recorded?.length ? recorded : messages.flatMap((m) => moveIn(m) ?? [])).filter(
    (m) => m.state !== "needsYou",
  );
  const rows = shown
    .filter((m, i) => m.state !== shown[i - 1]?.state)
    .map((m): StreamRow => ({ type: "status", ...m }));
  if (rows.length || card.state === "needsYou") return rows;
  // A task older than the record knows only where it is now.
  return [{ type: "status", id: "status-0", atMs: card.sinceMs, state: card.state }];
}

/** Whether `m` is what the Lead said last of work that is done. */
export function closes({ card, messages, moves }: TaskDetail, m: Message): boolean {
  if (card.state !== "done" || m.author !== "Lead") return false;
  const done = moves?.findLast((s) => s.state === "done")?.atMs ?? card.sinceMs ?? 0;
  return m.atMs >= done && messages.findLast((x) => x.author === "Lead" && !isEvent(x))?.id === m.id;
}

export function rowsOf(detail: TaskDetail, all: readonly Decision[]): StreamRow[] {
  const questions = questionsOf(detail, all);
  const comments = detail.comments ?? [];
  const asked = new Set(questions.map((d) => d.id));
  const onCards = new Set(comments.flatMap((c) => c.requests));
  const status = statusRows(detail);
  const isMove = (m: Message) =>
    moveIn(m) !== null || (m.kind === "round" && isEvent(m) && status.some((s) => Math.abs(s.atMs - m.atMs) < SAME_MS));
  const said = detail.messages
    .filter((m) => !onCards.has(m.id) && !isMove(m))
    // A question is a card of its own; the person's answer to it stays a message.
    .filter((m) => m.author === "You" || m.decision === null || !asked.has(m.decision))
    .map((message): StreamRow => ({
      type: isEvent(message) ? "event" : "message",
      id: message.id,
      atMs: message.atMs,
      message,
    }));
  const rows: StreamRow[] = [
    ...status,
    ...said,
    ...comments.map((comment): StreamRow => ({
      type: "comment",
      id: comment.id,
      atMs: comment.atMs ?? comment.draft?.atMs ?? Number.MAX_SAFE_INTEGER,
      comment,
    })),
    ...questions.map((decision): StreamRow => ({
      type: "question",
      id: decision.id,
      atMs: decision.askedMs,
      decision,
    })),
  ];
  const { cleanup } = detail;
  if (cleanup) rows.push({ type: "cleanup", id: "cleanup", atMs: cleanup.atMs, freedBytes: cleanup.freedBytes });
  return rows.sort((a, b) => a.atMs - b.atMs || rank(a) - rank(b));
}

/** The team stands still, or words are not posted, until the person says something. */
export const isWaiting = (row: StreamRow): boolean =>
  row.type === "question"
    ? row.decision.state === "waiting"
    : row.type === "comment" && (row.comment.state === "waitsForYou" || row.comment.state === "replyWaits");

const NEWS = new Set<TaskComment["state"]>(["new", "waitsForYou", "repliedToYou", "replyWaits"]);
const LANDS = new Set<Message["kind"]>(["landed", "manualEdit"]);

export function matches(row: StreamRow, filter: StreamFilter): boolean {
  if (filter === "all") return true;
  if (row.type === "question") return filter === "you";
  if (row.type === "comment") {
    const { source, state } = row.comment;
    if (filter === "comments") return source !== "teamReview";
    return filter === "you" ? NEWS.has(state) : filter === "team" && source === "teamReview";
  }
  if (row.type === "status" || row.type === "cleanup") return filter === "team" || filter === "changes";
  const { message: m } = row;
  if (filter === "team") return true;
  if (filter === "changes")
    return LANDS.has(m.kind) || (m.candidate !== null && (m.kind === "handoff" || m.kind === "result"));
  return filter === "you" && (m.author === "You" || mentionsOf(m.text).includes("You"));
}

/** Rows that stay in view however long ago the last change of state was. */
const LEAST = 4;
/** Fewer than this are shown rather than hidden behind a button. */
const WORTH = 3;

/** How many rows of the beginning are folded: up to the last change of state, but nothing that waits. */
export function foldedOf(rows: readonly StreamRow[]): number {
  const status = rows.findLastIndex((r) => r.type === "status");
  const waits = rows.findIndex(isWaiting);
  const to = Math.min(rows.length - LEAST, status < 0 ? rows.length : status, waits < 0 ? rows.length : waits);
  return to < WORTH ? 0 : to;
}

/** Written by somebody else since the person last looked. */
export const isUnread = (row: StreamRow, seenMs: number | null): boolean =>
  seenMs !== null &&
  row.atMs > seenMs &&
  row.atMs !== Number.MAX_SAFE_INTEGER &&
  row.type !== "status" &&
  row.type !== "cleanup" &&
  !(row.type === "message" && row.message.author === "You") &&
  !(row.type === "comment" && row.comment.own);
