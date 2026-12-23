/** The sample's review of a colleague's pull request, and what the person's actions make of it. */
import type {
  FactoryAction,
  PullRequestReview,
  PullRequestThread,
  ReviewCard,
  ReviewFinding,
  TaskComment,
  TaskDetail,
} from "@/platform/ipc";
import { now } from "../shared/format";
import { comment } from "./comments";
import { at } from "./people";
import { card } from "./table";
import { detailOf, event, say } from "./task-parts";

/** The card's number on the board; the page shows the pull request's. */
export const REVIEW = 61;
const PR = 8790;
const url = `https://dev.azure.com/example/Shop/_git/shop/pullrequest/${PR}`;
const branch = "feature/CRT-752-menu-allergens";

const cardOf = (r: PullRequestReview): ReviewCard => {
  const unsent = r.findings.filter((f) => f.thread === null);
  const own = r.threads.filter((t) => t.comments[0]!.me && (t.state === "active" || t.state === "pending"));
  return {
    pullRequest: r.id,
    author: r.author,
    url: r.url,
    stage: r.stage,
    drafted: unsent.length,
    kept: unsent.filter((f) => f.keep).length,
    sent: r.findings.length - unsent.length,
    open: own.length,
    replied: own.filter((t) => !t.comments.at(-1)!.me).length,
    vote: r.sentVote,
    state: r.state,
  };
};

const finding = (
  id: string,
  tag: ReviewFinding["tag"],
  path: string,
  line: number,
  text: string,
  why: string | null = null,
): ReviewFinding => ({
  id,
  path,
  line: line - 1,
  text,
  tag,
  why,
  keep: tag !== "question",
  own: false,
  edited: false,
  thread: null,
});

const thread = (id: number, over: Partial<PullRequestThread>): PullRequestThread => ({
  id,
  state: "active",
  path: null,
  line: null,
  url: `${url}?discussionId=${id}`,
  comments: [],
  ...over,
});

const drafted: PullRequestReview = {
  provider: "azureDevOps",
  id: PR,
  url,
  title: "Show allergens on the menu",
  author: "Noor Bakr",
  description: "Each dish gets a list of allergens, and the menu shows it under the dish.",
  source: branch,
  target: "main",
  commit: "7be1c04a",
  base: "5d20b7f1",
  state: "open",
  stage: "drafted",
  ticket: {
    key: "CRT-752",
    title: "Guests cannot see allergens",
    kind: "Story",
    url: "https://jira.example.org/browse/CRT-752",
  },
  ticketStatus: "Review",
  files: 6,
  added: 142,
  removed: 18,
  findings: [
    finding(
      "f1",
      "mustFix",
      "src/Menu/MenuService.cs",
      41,
      "A dish without allergens returns null here, and the menu page reads `.Length` on it. Return an empty list.",
      "12 of the 40 dishes have no allergens, so the menu would not open for them.",
    ),
    finding(
      "f2",
      "suggestion",
      "src/Menu/Dish.cs",
      18,
      "The allergens are free text. The 14 allergens the label rules name would fit an enum, so that a typo cannot hide one.",
    ),
    finding(
      "f3",
      "suggestion",
      "tests/Menu/MenuServiceShould.cs",
      77,
      "No test covers a dish with no allergens. It is the case that fails above.",
    ),
    finding(
      "f4",
      "question",
      "flows/menu.http",
      12,
      "Is the list in the order the kitchen entered it? The flow expects it sorted.",
    ),
  ],
  vote: "approveWithSuggestions",
  sentMs: null,
  sentVote: null,
  reviewers: [
    { name: "Sam Jansen", me: true, required: true, vote: null },
    { name: "Ida Holm", me: false, required: true, vote: "approve" },
    { name: "Omar Reyes", me: false, required: false, vote: "waitForAuthor" },
  ],
  approvalsNeeded: 2,
  build: { name: "Validation", state: "passed", atMs: at("14:52") },
  workItem: { name: "CRT-752", state: "passed", atMs: null },
  threads: [
    thread(301, {
      comments: [
        {
          id: 1,
          author: "Ida Holm",
          me: false,
          text: "Approved from my side. The allergen names will need translating later, not in this pull request.",
          atMs: at("14:40"),
        },
      ],
    }),
  ],
  problem: null,
};

const idOf = (thread: number, comment: number) => `pr:${PR}:${thread}:${comment}`;

/** The pull request's threads as the card's comments, as the factory keeps them; drafts stay. */
function commentsOf(review: PullRequestReview, before: readonly TaskComment[]): TaskComment[] {
  const threads = review.threads.map((t) => {
    const [first, ...rest] = t.comments;
    const id = idOf(t.id, first!.id);
    const was = before.find((c) => c.id === id);
    const own = first!.me;
    const open = t.state === "active" || t.state === "pending";
    const answered = rest.length > 0 && !rest.at(-1)!.me;
    const state: TaskComment["state"] = was?.draft
      ? "replyWaits"
      : !open
        ? "closed"
        : own
          ? answered
            ? "repliedToYou"
            : "posted"
          : rest.at(-1)?.me
            ? "answered"
            : "new";
    return comment(id, "pullRequest", own ? "You" : first!.author, first!.atMs, first!.text, {
      url: t.url,
      path: t.path,
      line: t.line,
      thread: t.state,
      replies: rest.map((k) => ({
        id: idOf(t.id, k.id),
        author: k.me ? "You" : k.author,
        role: null,
        atMs: k.atMs,
        text: k.text,
        own: k.me,
      })),
      own,
      liked: was?.liked ?? false,
      draft: was?.draft ?? null,
      state,
    });
  });
  const waiting = before.filter((c) => c.source !== "pullRequest" || !c.text);
  return [...threads, ...waiting];
}

const withReview = (detail: TaskDetail, review: PullRequestReview): TaskDetail => ({
  ...detail,
  card: { ...detail.card, revision: detail.card.revision + 1, review: cardOf(review) },
  review,
  comments: commentsOf(review, detail.comments ?? []),
});

/** After the person did something with a comment of the card: the threads and the card say the same. */
export function followed(detail: TaskDetail): TaskDetail {
  const r = detail.review;
  if (!r) return detail;
  let next = 400 + r.threads.length;
  const threads = (detail.comments ?? []).flatMap((c): PullRequestThread[] => {
    if (c.source !== "pullRequest" || !c.text) return [];
    const at = /^pr:\d+:(\d+):(\d+)$/.exec(c.id);
    const id = at ? Number(at[1]) : next++;
    const said = (n: number, k: Pick<TaskComment, "own" | "author" | "text" | "atMs">) => ({
      id: n,
      author: k.own ? "Sam Jansen" : k.author,
      me: k.own,
      text: k.text,
      atMs: k.atMs,
    });
    const first = at ? Number(at[2]) : 1;
    const comments = [said(first, c), ...c.replies.map((k, i) => said(first + i + 1, k))];
    return [thread(id, { state: c.thread ?? "active", path: c.path, line: c.line, comments })];
  });
  return withReview(detail, { ...r, threads });
}

export function draftedReview(): TaskDetail {
  const made = card(REVIEW, {
    title: drafted.title,
    state: "review",
    line: "Noor Bakr asks for your review. 4 comments are drafted",
    sinceMs: at("14:54"),
  });
  const detail = detailOf(made, {
    workspace: { state: "ready", path: `/work/shop-worktrees/pr-${PR}`, branch, note: null, running: null },
    messages: [
      event("r1", "15:01", `Noor Bakr asked for your review of pull request \`${PR}\`.`),
      say(
        "r5",
        "Reviewer",
        "15:03",
        `In short: each dish gets an \`allergens\` list and the menu shows it. 6 files, all in the menu module. It belongs to \`${drafted.ticket!.key}\`.`,
      ),
      event("r2", "15:04", `Worktree \`pr-${PR}\` made on \`${branch}\`.`),
      say(
        "r3",
        "Reviewer",
        "15:09",
        "Pre-review done: 1 must fix, 2 suggestions and 1 question. I drafted a comment for each. Pick the ones to send, and change any of them first.",
      ),
    ],
  });
  return withReview(detail, drafted);
}

const mine = (id: number, text: string, atMs: number) => ({ id, author: "Sam Jansen", me: true, text, atMs });

/** What `action` makes of the review; `null` when it is none of a review's. */
export function reviewed(detail: TaskDetail, action: FactoryAction): TaskDetail | null {
  const r = detail.review;
  if (!r) return null;
  const change = (to: Partial<PullRequestReview>) => {
    // As the engine has it: what is on the pull request is no draft any more.
    if (r.stage === "sent") throw new Error("This review was sent. Write on the pull request instead.");
    return withReview(detail, { ...r, ...to });
  };
  switch (action.type) {
    case "editFinding": {
      const { keep, text, tag } = action.change;
      return change({
        findings: r.findings.map((f) =>
          f.id === action.finding
            ? {
                ...f,
                keep: keep ?? f.keep,
                text: text ?? f.text,
                tag: tag ?? f.tag,
                edited: f.edited || (!f.own && (text !== null || tag !== null)),
              }
            : f,
        ),
      });
    }
    case "addFinding": {
      const { path, line, text, tag } = action.finding;
      const own: ReviewFinding = {
        id: `f${r.findings.length + 1}`,
        path,
        line,
        text,
        tag,
        why: null,
        keep: true,
        own: true,
        edited: false,
        thread: null,
      };
      return change({ findings: [...r.findings, own] });
    }
    case "setReviewVote":
      return change({ vote: action.vote });
    case "sendReview": {
      const threads = [...r.threads];
      const findings = r.findings.map((f) => {
        if (!f.keep) return f;
        const id = 310 + threads.length;
        threads.push(thread(id, { path: f.path, line: f.line, comments: [mine(1, f.text, now())] }));
        return { ...f, thread: id };
      });
      const reviewers = r.reviewers.map((x) => (x.me ? { ...x, vote: r.vote } : x));
      return change({ stage: "sent", sentMs: now(), sentVote: r.vote, findings, threads, reviewers });
    }
    case "readReviewAgain":
      return change({ problem: null });
    default:
      return null;
  }
}

/** Sent at 15:14, and Noor Bakr answered the first comment. */
export function sentReview(): TaskDetail {
  const sent = reviewed(draftedReview(), { type: "sendReview", task: REVIEW })!;
  const review = sent.review!;
  const threads = review.threads.map((t, i) => {
    if (!t.comments[0]!.me) return t;
    const comments = [{ ...t.comments[0]!, atMs: at("15:14") }];
    // The first of the person's own.
    if (i === 1)
      comments.push({
        id: 2,
        author: "Noor Bakr",
        me: false,
        text: "Good catch. It returns an empty list in the next push.",
        atMs: at("15:21"),
      });
    return { ...t, comments };
  });
  const messages = [
    ...sent.messages,
    {
      ...event("r4", "15:14", "Sent 3 comments and voted Approve with Suggestions."),
      task: REVIEW,
    },
    {
      ...event("r6", "15:14", `Worktree \`pr-${PR}\` is kept until the pull request is merged.`),
      task: REVIEW,
    },
  ];
  const detail = withReview({ ...sent, messages }, { ...review, sentMs: at("15:14"), threads });
  return { ...detail, card: { ...detail.card, line: "1 comment answered" } };
}
