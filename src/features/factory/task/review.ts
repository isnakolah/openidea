/** What the page of a pull request's review says: its votes and tags, what the merge waits for, and its threads as cards. */
import type { tx as Tx } from "@/platform/i18n";
import type {
  PullRequestReview,
  PullRequestReviewer,
  PullRequestThread,
  ReviewTag,
  ReviewThreadState,
  ReviewVote,
} from "@/platform/ipc";
import type { CommentCardView } from "../shared/CommentCard";

type Tone = "ok" | "warn" | "bad" | "info" | "muted";

export const TAGS: Record<ReviewTag, { label: string; tone: "bad" | "info" | "muted" }> = {
  mustFix: { label: "Must fix", tone: "bad" },
  suggestion: { label: "Suggestion", tone: "info" },
  question: { label: "Question", tone: "muted" },
};

/** The votes the person can give, in the order of the menu. */
export const VOTES: readonly { vote: ReviewVote; label: string }[] = [
  { vote: "approve", label: "Approve" },
  { vote: "approveWithSuggestions", label: "Approve with Suggestions" },
  { vote: "waitForAuthor", label: "Wait for the Author" },
  { vote: "reject", label: "Reject" },
];

export const voteLabel = (vote: ReviewVote) => VOTES.find((v) => v.vote === vote)!.label;

/** A vote that was given, under its reviewer's name. */
export function votedAs(vote: ReviewVote | null): { label: string; icon: string; tone: Tone } {
  switch (vote) {
    case "approve":
      return { label: "Approved", icon: "check", tone: "ok" };
    case "approveWithSuggestions":
      return { label: "Approved with suggestions", icon: "check", tone: "ok" };
    case "waitForAuthor":
      return { label: "Waiting for the author", icon: "clock", tone: "warn" };
    case "reject":
      return { label: "Rejected", icon: "close", tone: "bad" };
    default:
      return { label: "No vote yet", icon: "minus", tone: "muted" };
  }
}

const THREAD_STATES: readonly { state: ReviewThreadState; label: string }[] = [
  { state: "active", label: "Active" },
  { state: "pending", label: "Pending" },
  { state: "resolved", label: "Resolved" },
  { state: "wontFix", label: "Won't fix" },
  { state: "closed", label: "Closed" },
];

export const isOpenThread = (t: PullRequestThread) => t.state === "active" || t.state === "pending";
export const isOwnThread = (t: PullRequestThread) => t.comments[0]?.me === true;

/** The one line on where the review stands. */
export function standing(review: PullRequestReview): string {
  if (review.state === "merged") return "Merged";
  if (review.state === "abandoned") return "Abandoned";
  switch (review.stage) {
    case "reading":
      return "The Reviewer reads it";
    case "drafted":
      return "Comments drafted";
    case "sending":
      return "Sending…";
    default:
      return "Sent";
  }
}

/** Whether the person can still change what is sent. */
export const isDraft = (review: PullRequestReview) =>
  review.state === "open" && (review.stage === "reading" || review.stage === "drafted");

// ------------------------------------------------------------------------------------- the merge

interface MergeRow {
  id: "build" | "workItem" | "approvals" | "comments";
  label: string;
  value: string;
  ok: boolean;
}

interface Merge {
  ready: boolean;
  headline: string;
  approvals: { given: number; needed: number };
  rows: MergeRow[];
}

const approves = (r: PullRequestReviewer) => r.vote === "approve" || r.vote === "approveWithSuggestions";

/** What has to hold before the merge, and the first thing that does not. */
export function mergeOf(review: PullRequestReview, tx: typeof Tx): Merge {
  const given = review.reviewers.filter(approves).length;
  const owed = review.reviewers.filter((r) => r.required && !approves(r)).length;
  const missing = Math.max(review.approvalsNeeded - given, owed);
  const needed = Math.max(review.approvalsNeeded, given + missing);
  const rejected = review.reviewers.some((r) => r.vote === "reject");
  const open = review.threads.filter(isOpenThread).length;
  const { build, workItem } = review;

  const rows: MergeRow[] = [];
  if (build)
    rows.push({
      id: "build",
      label: tx("Build"),
      ok: build.state === "passed",
      value:
        build.state === "passed"
          ? tx`${build.name} has passed`
          : build.state === "failed"
            ? tx`${build.name} failed`
            : tx`${build.name} is not done`,
    });
  if (workItem)
    rows.push({
      id: "workItem",
      label: tx("Work item"),
      ok: workItem.state === "passed",
      value: workItem.state === "passed" && workItem.name ? tx`${workItem.name} linked` : tx("None linked"),
    });
  rows.push({
    id: "approvals",
    label: tx("Approvals"),
    ok: missing === 0 && !rejected,
    value: rejected ? tx("Rejected") : needed ? tx`${given} of ${needed}` : tx("None needed"),
  });
  rows.push({
    id: "comments",
    label: tx("Comments"),
    ok: open === 0,
    value: open ? tx`${open} to resolve` : tx("None open"),
  });

  const headline = rejected
    ? tx("Rejected")
    : missing
      ? missing === 1
        ? tx("1 approval missing")
        : tx`${missing} approvals missing`
      : open
        ? open === 1
          ? tx("1 comment open")
          : tx`${open} comments open`
        : build && build.state !== "passed"
          ? build.state === "failed"
            ? tx("Build failed")
            : tx("Build not done")
          : workItem && workItem.state !== "passed"
            ? tx("No work item linked")
            : tx("Ready");
  return { ready: rows.every((r) => r.ok), headline, approvals: { given, needed }, rows };
}

// ------------------------------------------------------------------------------------- the threads

/** What the cards do; the page gives it. */
export interface ThreadDoes {
  openFile: (path: string, line: number | null) => void;
  openUrl: (url: string) => void;
  copy: (text: string) => void;
  reply: (thread: number) => void;
  setState: (thread: number, state: ReviewThreadState) => void;
  askLead: (label: string, text: string) => void;
}

/** A thread of the pull request as a comment card. Lines are shown from 1. */
export function threadCard(
  review: PullRequestReview,
  thread: PullRequestThread,
  does: ThreadDoes,
  tx: typeof Tx,
): CommentCardView {
  const [first, ...replies] = thread.comments;
  const own = isOwnThread(thread);
  const open = isOpenThread(thread);
  const waits = own && !replies.length;
  const nameOf = (c: { me: boolean; author: string }) => (c.me ? tx("You") : c.author);
  const who = nameOf(first!);
  const tag = review.findings.find((f) => f.thread === thread.id)?.tag;
  const status = tx(THREAD_STATES.find((s) => s.state === thread.state)!.label);
  const { path } = thread;
  const line = thread.line === null ? null : thread.line + 1;
  const last = thread.comments.at(-1)!;
  const url = thread.url || review.url;
  return {
    id: `thread-${thread.id}`,
    source: "pullRequest",
    author: who,
    whenMs: first!.atMs,
    ref: {
      label: tx`PR ${review.id}`,
      tip: tx("Open in Azure DevOps"),
      open: () => does.openUrl(url),
    },
    file: path === null ? null : { path, line, open: () => does.openFile(path, line) },
    tag: tag ? { label: tx(TAGS[tag].label), tone: tag === "mustFix" ? "bad" : "info" } : null,
    thread: { status, closed: !open },
    body: first!.text,
    replies: replies.map((r) => ({ id: `${thread.id}-${r.id}`, author: nameOf(r), whenMs: r.atMs, body: r.text })),
    state: !open
      ? { label: status, tone: "ok" }
      : !own
        ? { label: tx("From another reviewer"), tone: "muted" }
        : last.me
          ? { label: tx("Waits for the author"), tone: "muted" }
          : { label: tx("Replied to you"), tone: "info" },
    reply: waits ? undefined : () => does.reply(thread.id),
    askLead: waits ? undefined : () => does.askLead(tx`${who} on pull request ${review.id}`, last.text),
    resolve: open ? () => does.setState(thread.id, "resolved") : undefined,
    reopen: open ? undefined : () => does.setState(thread.id, "active"),
    more: [
      ...THREAD_STATES.map(({ state, label }) => ({
        id: state,
        label: tx(label),
        checked: state === thread.state,
        run: () => {
          if (state !== thread.state) does.setState(thread.id, state);
        },
      })),
      { id: "copy", label: tx("Copy Link"), separatorBefore: true, run: () => does.copy(url) },
      { id: "open", label: tx("Open in Azure DevOps"), run: () => does.openUrl(url) },
    ],
  };
}

/** "src/Menu.cs:41" as a file and a 0-based line. */
export function placeIn(text: string): { path: string | null; line: number | null } {
  const [, path, line] = /^(.*?)(?::(\d+))?$/.exec(text.trim())!;
  if (!path) return { path: null, line: null };
  return { path: path.replace(/\\/g, "/"), line: line && Number(line) > 0 ? Number(line) - 1 : null };
}

/** The number in "8790", "!8790" or a pull request's link. */
export function pullRequestIn(text: string): number | null {
  const found = /^(?:#|!)?(\d+)$/.exec(text.trim()) ?? /\/pullrequest\/(\d+)(?:[/?#]|$)/i.exec(text);
  const id = found ? Number(found[1]) : 0;
  return id > 0 && Number.isSafeInteger(id) ? id : null;
}
