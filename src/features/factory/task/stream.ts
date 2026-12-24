/** A task's activity as rows: what was said, what people wrote outside, what waits, and what happened. */
import { tx as txNow } from "@/platform/i18n";
import type { Decision, LeadChange, Member, Message, TaskComment, TaskDetail } from "@/platform/ipc";
import type { Decided } from "../shared/decisionWords";
import type { CommentCardView } from "../shared/CommentCard";
import { authorOf } from "../shared/comments";
import { bytes, now } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { isEvent } from "../shared/Message";
import type { ActivityTab } from "./activityState";
import { decisionsOf, kindOfDecision } from "./decisions";
import type { HistoryKind, HistoryLine } from "./historyLines";
import type { PageOf } from "./pageOf";
import type { ThreadOf } from "./ThreadRow";

/** `who`: the name the row is found under, in the person's language; "" when nobody is known to have done it. */
export type StreamRow = { id: string; atMs: number; who: string } &
  /** `decided`: the Lead's decision, or what the Factory did by itself. */
  (
    | { type: "history"; line: HistoryLine; decided?: Decided }
    | { type: "message"; message: Message }
    | { type: "question"; decision: Decision }
    | { type: "comment"; comment: TaskComment }
    /** A comment on a ticket the team has no task for. */
    | { type: "note"; view: CommentCardView; thread?: ThreadOf }
  );

/** What the activity is narrowed to. An empty set leaves everything in. */
export interface ActivityView {
  tab: ActivityTab;
  who: ReadonlySet<string>;
  /** Kinds of event; they count in History alone. */
  kinds: ReadonlySet<HistoryKind>;
}

/** Words that are not posted yet have no time: they are the newest. */
const NOT_YET = Number.MAX_SAFE_INTEGER;
/** Two records of one moment: the line the factory writes, and what it is about. */
const SAME_MS = 2_000;
/** What two sources noted of one move, each when it learned of it. */
const NEAR_MS = 2 * 60_000;

/** Of what happened at one moment: what brought the task to a state, then the state, then what followed. */
function rank(row: StreamRow): number {
  if (row.type === "message") return ["handoff", "result"].includes(row.message.kind) ? 0 : 3;
  if (row.type !== "history") return 3;
  const { kind } = row.line;
  return kind === "pullRequest" || kind === "decision" ? 1 : kind === "status" ? 2 : 3;
}

/** The task's questions, each once; the factory's own copy is the newer one. */
export function questionsOf(detail: TaskDetail, all: readonly Decision[]): Decision[] {
  const mine = all.filter((d) => d.task === detail.card.id);
  return [...mine, ...detail.decisions.filter((d) => !mine.some((o) => o.id === d.id))];
}

/** Whether `m` says nothing but the answer the question's own row and the history show. */
function repeatsAnswer(m: Message, asked: ReadonlyMap<string, Decision>): boolean {
  const d = m.decision === null ? undefined : asked.get(m.decision);
  if (!d) return false;
  // The question itself, as the team wrote it down.
  if (m.author !== "You") return true;
  const chosen = d.options.find((o) => o.id === d.answer);
  const text = m.text.trim();
  return text === "" || text === d.answer || text === chosen?.label;
}

const KINDS: readonly (readonly [RegExp, HistoryKind])[] = [
  [/^\*\*(?:Moved|Back) to /, "status"],
  [/^Linked [A-Z][A-Z0-9]*-\d|\b(?:worktree|branch|commit)/i, "code"],
  [/\bpull request\b/i, "pullRequest"],
  [/\bJira\b/, "jira"],
  [/\b(?:answered|approved|declined)\b/i, "decision"],
];
const kindOf = (text: string): HistoryKind => KINDS.find(([words]) => words.test(text))?.[1] ?? "status";

const isAbout = (line: HistoryLine, id: string) => line.id === id || line.id.endsWith(`:${id}`);
const isNear = (line: HistoryLine, { atMs }: { atMs: number }) => Math.abs(line.atMs - atMs) <= NEAR_MS;

/** The line of a change: its own, or the move of the ticket that it made. */
const isOf = (line: HistoryLine, change: LeadChange) =>
  isAbout(line, change.id) ||
  (!!change.ticket && line.id.startsWith("ticket:") && isAbout(line, change.ticket.to) && isNear(line, change));

const SENT_BACK = /^\*\*Back to /;

const NO_CHANGES: readonly LeadChange[] = [];

/**
 * The history, with those lines of the factory's own that it does not tell already, and each decision once.
 * `plan`: the project's changes, for a task that was added from this one.
 */
export function historyOf(
  detail: TaskDetail,
  all: readonly HistoryLine[],
  tx: typeof txNow,
  plan: readonly LeadChange[] = NO_CHANGES,
): StreamRow[] {
  const decisions = decisionsOf(detail, all, plan, isOf);
  const lines = all.filter((l) => !decisions.lines.has(l));
  const decided = decisions.made.map((d): StreamRow => {
    const said = detail.messages.find((m) => m.id === d.message);
    const line: HistoryLine = {
      id: d.message ?? d.change!.id,
      atMs: d.change?.atMs ?? said!.atMs,
      kind: kindOfDecision(d),
      who: d.by === "you" ? tx("You") : d.by === "factory" ? tx("Factory") : tx("Lead"),
      icon: null,
      text: d.what,
      recorded: true,
    };
    return { type: "history", id: line.id, atMs: line.atMs, who: line.who, line, decided: d };
  });
  const more: HistoryLine[] = [];
  for (const m of detail.messages.filter((m) => isEvent(m) && !decisions.said.has(m.id))) {
    const kind = kindOf(m.text);
    const known = lines.some(
      (l) =>
        isAbout(l, m.id) ||
        (l.kind === kind && Math.abs(l.atMs - m.atMs) < SAME_MS) ||
        (SENT_BACK.test(m.text) && l.id.startsWith("back:") && isNear(l, m)),
    );
    if (!known) more.push({ id: m.id, atMs: m.atMs, kind, who: "", icon: null, text: m.text, recorded: true });
  }
  const { cleanup } = detail;
  if (cleanup && !lines.some((l) => l.kind === "code" && Math.abs(l.atMs - cleanup.atMs) < SAME_MS))
    more.push({
      id: "cleanup",
      atMs: cleanup.atMs,
      kind: "code",
      who: "",
      icon: null,
      text: tx`Worktree removed, ${bytes(cleanup.freedBytes)} freed. The conversation and its proof are kept.`,
    });
  return [...decided, ...[...lines, ...more].map(told)];
}

const told = (line: HistoryLine): StreamRow => ({
  type: "history",
  id: line.id,
  atMs: line.atMs,
  who: line.who,
  line,
});

export interface StreamSources {
  /** The questions the project's snapshot holds. */
  decisions: readonly Decision[];
  /** What happened, as `historyLines` tells it. */
  lines: readonly HistoryLine[];
  members: readonly Member[];
  /** The project's changes: a task that was added from this one is among them. */
  plan?: readonly LeadChange[];
  /** The comments of a ticket without a task. */
  notes?: readonly CommentCardView[];
  /** What people wrote on the ticket's pull requests, but for the task's own. */
  threads?: readonly ThreadOf[];
  /** A component that keeps the rows gives its own, so that they follow the language. */
  tx?: typeof txNow;
}

/** Everything about the page's task or ticket, oldest first. */
export function rowsOf(
  page: PageOf,
  { decisions, lines, members, plan = NO_CHANGES, notes = [], threads = [], tx = txNow }: StreamSources,
): StreamRow[] {
  const byTime = (rows: StreamRow[]) => rows.sort((a, b) => a.atMs - b.atMs || rank(a) - rank(b));
  const noted = (view: CommentCardView, thread?: ThreadOf): StreamRow => ({
    type: "note",
    id: view.id,
    atMs: view.whenMs ?? NOT_YET,
    who: view.author,
    view,
    ...(thread && { thread }),
  });
  const written = [...notes.map((view) => noted(view)), ...threads.map((of) => noted(of.view, of))];
  if (page.kind === "ticket") return byTime([...lines.toReversed().map((line) => told(line)), ...written]);
  const { detail } = page;
  const questions = questionsOf(detail, decisions);
  const comments = detail.comments ?? [];
  const asked = new Map(questions.map((d) => [d.id, d]));
  const onCards = new Set(comments.flatMap((c) => c.requests));
  const nameOf = (name: string) => tx(calledIn(name, members));
  const { said } = decisionsOf(detail, lines, plan, isOf);
  return byTime([
    ...written,
    ...historyOf(detail, lines.toReversed(), tx, plan),
    ...detail.messages
      .filter((m) => !isEvent(m) && !said.has(m.id) && !onCards.has(m.id) && !repeatsAnswer(m, asked))
      .map((message): StreamRow => ({
        type: "message",
        id: message.id,
        atMs: message.atMs,
        who: nameOf(isOwn(message) ? "You" : message.author),
        message,
      })),
    ...comments.map((comment): StreamRow => ({
      type: "comment",
      id: comment.id,
      atMs: comment.atMs ?? comment.draft?.atMs ?? NOT_YET,
      who: comment.own ? tx("You") : authorOf(comment, members),
      comment,
    })),
    ...questions.map((decision): StreamRow => ({
      type: "question",
      id: decision.id,
      atMs: decision.askedMs,
      who: nameOf(askerOf(decision)),
      decision,
    })),
  ]);
}

/** Who asks: what the factory asks by itself comes from the Lead. */
export const askerOf = ({ by }: Decision) => (by === "Factory" ? "Lead" : by);

/** The person's own words, also those the Lead passed on from its conversation. */
const isOwn = (m: Message) => m.author === "You" || !!m.through;

/** The tab a row is in besides All. */
export function tabOf(row: StreamRow): Exclude<ActivityTab, "all"> {
  switch (row.type) {
    case "history":
      return "history";
    case "question":
      return "team";
    case "comment":
      return row.comment.source === "teamReview" ? "team" : "comments";
    case "message":
      return isOwn(row.message) ? "comments" : "team";
    default:
      return "comments";
  }
}

/** Everybody who had a part in it, each by the name they are found under. */
export const namesOf = (row: StreamRow): readonly string[] =>
  (row.type === "history" ? row.line.by : undefined) ?? (row.who ? [row.who] : []);

export function matches(row: StreamRow, { tab, who, kinds }: ActivityView): boolean {
  if (tab !== "all" && tabOf(row) !== tab) return false;
  if (who.size && !namesOf(row).some((name) => who.has(name))) return false;
  return tab !== "history" || !kinds.size || (row.type === "history" && kinds.has(row.line.kind));
}

/** The team stands still, or words are not posted, until the person says something. */
export const isWaiting = (row: StreamRow): boolean =>
  row.type === "question"
    ? row.decision.state === "waiting"
    : row.type === "comment" && (row.comment.state === "waitsForYou" || row.comment.state === "replyWaits");

/** Rows that are shown however many there are. */
const LEAST = 20;
/** Fewer than this are shown rather than hidden behind a button. */
const WORTH = 3;

/** How many rows of the beginning are folded when there are many: nothing that waits. */
export function foldedOf(rows: readonly StreamRow[]): number {
  const waits = rows.findIndex(isWaiting);
  const to = Math.min(rows.length - LEAST, waits < 0 ? rows.length : waits);
  return to < WORTH ? 0 : to;
}

/** Written by somebody else since the person last looked. */
export const isUnread = (row: StreamRow, seenMs: number | null): boolean =>
  seenMs !== null &&
  row.atMs > seenMs &&
  row.atMs !== NOT_YET &&
  row.type !== "history" &&
  row.type !== "note" &&
  !(row.type === "message" && isOwn(row.message)) &&
  !(row.type === "comment" && row.comment.own);

/** When the last thing happened that has a time; 0 when nothing did. */
export const newestOf = (rows: readonly StreamRow[]): number =>
  rows.reduce((ms, r) => (r.atMs === NOT_YET ? ms : Math.max(ms, r.atMs)), 0);

/** The day of a row as the number of its midnight. What is not posted yet is of today. */
export const dayOf = (row: StreamRow): number => new Date(row.atMs === NOT_YET ? now() : row.atMs).setHours(0, 0, 0, 0);

/** So many events in a row are shown one by one; more are counted, between what people wrote. */
const RUN = 5;

/** A row, or how many events happened in a row on one day. */
export type StreamItem = { type: "row"; row: StreamRow } | { type: "changes"; id: string; rows: readonly StreamRow[] };

/**
 * The rows with their long runs of events counted. Where nobody wrote anything the events are what one came for, and
 * they stay. So does one from after `since`, when the page was opened. A decision counts like any other: its Undo is
 * one click further away.
 */
export function inRuns(rows: readonly StreamRow[], since: number): StreamItem[] {
  if (rows.every((r) => r.type === "history")) return rows.map((row) => ({ type: "row", row }));
  const items: StreamItem[] = [];
  let run: StreamRow[] = [];
  const end = () => {
    if (run.length > RUN) {
      const oldest = run.reduce((a, b) => (b.atMs < a.atMs ? b : a));
      items.push({ type: "changes", id: oldest.id, rows: run });
    } else items.push(...run.map((row) => ({ type: "row" as const, row })));
    run = [];
  };
  for (const row of rows) {
    const counts = row.type === "history" && row.atMs <= since;
    if (run[0] && (!counts || dayOf(run[0]) !== dayOf(row))) end();
    if (counts) run.push(row);
    else items.push({ type: "row", row });
  }
  end();
  return items;
}
