/** What the page of a pull request's review says: its votes and tags, and what the merge waits for. */
import { executeAction } from "@/platform/actions";
import { t, type tx as Tx } from "@/platform/i18n";
import type {
  MergeCheck,
  PullRequestReview,
  PullRequestReviewer,
  PullRequestThread,
  ReviewTag,
  ReviewVote,
  Ticket,
} from "@/platform/ipc";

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
      return { label: "Waiting for the author", icon: "hourglass", tone: "warn" };
    case "reject":
      return { label: "Rejected", icon: "close", tone: "bad" };
    default:
      return { label: "No vote yet", icon: "minus", tone: "muted" };
  }
}

const isOpenThread = (t: PullRequestThread) => t.state === "active" || t.state === "pending";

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
      return t("factory.sent");
  }
}

/** The ticket's own page opens, or its task's when the team works on it. */
export const openTicket = (ticket: Ticket) => void executeAction("factory.ticket.open", ticket.key);

/** Who the box writes to; the person sees where it goes, not the name in front. */
export const TO_REVIEWER = "@Reviewer ";

/**
 * Whether the keyboard is on nothing in particular while `el` is on screen: what had it is gone.
 * The task's tab may have given it to the page as a whole already.
 */
export function lostFocus(el: HTMLElement | null): boolean {
  if (!el || el.checkVisibility?.() === false) return false;
  const at = document.activeElement;
  return !at || at === document.body || (at.matches("[data-task-scroll]") && at.contains(el));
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

function buildLine({ name, state, atMs }: MergeCheck, tx: typeof Tx, stamp: (ms: number) => string): string {
  if (state === "running") return tx`${name} is not done`;
  if (atMs === null) return state === "passed" ? t("factory.check.passed", { name }) : tx`${name} failed`;
  const time = stamp(atMs);
  return state === "passed" ? t("factory.check.passedAt", { name, time }) : tx`${name} failed, ${time}`;
}

/**
 * What has to hold before the merge, and the first thing that does not. The row of the comments is
 * about the person's own; one of somebody else holds the merge too, and the headline says so last.
 */
export function mergeOf(review: PullRequestReview, tx: typeof Tx, stamp: (ms: number) => string): Merge {
  const given = review.reviewers.filter(approves).length;
  const owed = review.reviewers.filter((r) => r.required && !approves(r)).length;
  const missing = Math.max(review.approvalsNeeded - given, owed);
  const needed = Math.max(review.approvalsNeeded, given + missing);
  const rejected = review.reviewers.some((r) => r.vote === "reject");
  const threads = review.threads.filter(isOpenThread);
  const own = threads.filter((t) => t.comments[0]?.me).length;
  const others = threads.length - own;
  const { build, workItem } = review;

  const rows: MergeRow[] = [];
  if (build)
    rows.push({
      id: "build",
      label: tx("Build"),
      ok: build.state === "passed",
      value: buildLine(build, tx, stamp),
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
    label: t("factory.comments"),
    ok: own === 0,
    value: own ? tx`${own} to resolve` : others ? tx("None of yours open") : tx("None open"),
  });

  const openLine = (open: number) => (open === 1 ? tx("1 comment open") : tx`${open} comments open`);
  const headline = rejected
    ? tx("Rejected")
    : missing
      ? missing === 1
        ? tx("1 approval missing")
        : tx`${missing} approvals missing`
      : own
        ? openLine(own)
        : build && build.state !== "passed"
          ? build.state === "failed"
            ? tx("Build failed")
            : tx("Build not done")
          : workItem && workItem.state !== "passed"
            ? tx("No work item linked")
            : others
              ? openLine(others)
              : tx("Ready");
  return { ready: rows.every((r) => r.ok) && others === 0, headline, approvals: { given, needed }, rows };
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
