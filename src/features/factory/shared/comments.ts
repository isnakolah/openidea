/**
 * What the person does with a comment of a task, and the comment as it is shown. What the team drafts
 * for Jira or a pull request waits until `postDraft` sends it out; what the person writes themself goes
 * out at once with `postNow`.
 */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { t, tx } from "@/platform/i18n";
import type {
  FactoryAction,
  FactoryReceipt,
  Member,
  TaskComment,
  TaskCommentReply,
  TaskCommentSource,
  TaskCommentState,
  TaskDetail,
  TaskThreadStatus,
} from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { askLeadAbout } from "../board/leadAsk";
import { act, keepByProject, loadTask, onlyHere, setDraft, useFactory } from "../store";
import { attach, boxPlace, focusBox, rewrite, sourceOf } from "../task/activityState";
import { TAGS } from "../task/review";
import { openTaskSubView } from "../task/taskViews";
import type { CommentAction, CommentCardView, CommentMark } from "./CommentCard";
import { calledIn } from "./mentions";

/** What is open under a comment: an answer to its writer, a note for the team, or own words to change. */
export type CommentBox =
  | { comment: string; mode: "reply" | "team" }
  | { comment: string; mode: "edit"; reply: string | null };

/** The one box that is open, by task. */
export const useCommentBox = create<{ boxes: Readonly<Record<number, CommentBox | null>> }>(() => ({ boxes: {} }));
keepByProject(
  () => useCommentBox.getState(),
  (was) => useCommentBox.setState(was ?? { boxes: {} }),
);

export const setCommentBox = (task: number, box: CommentBox | null) =>
  useCommentBox.setState((s) => ({ boxes: { ...s.boxes, [task]: box } }));

/** Where the unsent words under a comment are kept. */
export const draftPlace = (comment: string) => `comment:${comment}`;

// ------------------------------------------------------------------------------------- what the person does

/** Says what was done. `undo` is offered with it. */
const said = (title: string, undo?: () => void) =>
  notifications().notify({
    level: "info",
    title,
    userInitiated: true,
    system: false,
    ...(undo ? { actions: [{ label: tx("Undo"), undo: true, run: onlyHere(undo) }] } : {}),
  });

/** A change of a comment. One that was refused may have left a reason on it, so the task is read again. */
async function change(task: number, action: FactoryAction): Promise<FactoryReceipt | null> {
  const receipt = await act(action);
  if (!receipt) await loadTask(task).catch(() => undefined);
  return receipt;
}

export function openReply(task: number, comment: TaskComment, mode: "reply" | "team"): void {
  setCommentBox(task, { comment: comment.id, mode });
}

/** The words wait under the comment; a note of the team's Reviewer gets them at once. */
export async function sendReply(task: number, comment: TaskComment, text: string): Promise<boolean> {
  if (!(await change(task, { type: "commentReply", task, comment: comment.id, text }))) return false;
  setDraft(draftPlace(comment.id), "");
  setCommentBox(task, null);
  return true;
}

export async function sendToTeam(task: number, comment: TaskComment, note: string): Promise<boolean> {
  const sent = await change(task, { type: "commentSend", task, comment: comment.id, note: note.trim() || null });
  if (!sent) return false;
  setDraft(draftPlace(comment.id), "");
  setCommentBox(task, null);
  return true;
}

export async function postDraft(task: number, comment: TaskComment, resolve: boolean): Promise<boolean> {
  if (!(await change(task, { type: "commentPost", task, comment: comment.id, resolve }))) return false;
  said(
    comment.source === "jira"
      ? tx("Posted in Jira as you.")
      : resolve
        ? tx("Posted on the pull request as you, and the thread is resolved.")
        : tx("Posted on the pull request as you."),
  );
  return true;
}

/**
 * A comment on the pull request the person reviews, posted at once: nobody of the team reads it
 * first. What can't be posted waits as a draft with the reason.
 */
export async function postOnPullRequest(task: number, text: string): Promise<boolean> {
  const written = await change(task, { type: "commentWrite", task, source: "pullRequest", text });
  if (!written?.made) return false;
  const posted = await change(task, { type: "commentPost", task, comment: written.made, resolve: false });
  if (posted) said(tx("Posted on the pull request as you."));
  return true;
}

/**
 * Posts the person's words at once and offers to take them back. `replyTo`: the comment they answer. `putBack`
 * runs once the comment is gone again, for the words to come back where they were written.
 * The receipt's `made` is the new comment.
 */
export async function postNow(
  task: number,
  source: TaskCommentSource,
  text: string,
  replyTo: string | null = null,
  putBack?: () => void,
): Promise<FactoryReceipt | null> {
  const receipt = await change(task, { type: "commentPostNow", task, source, text, replyTo });
  if (!receipt) return null;
  const { made } = receipt;
  const jira = source === "jira";
  const undo = async () => {
    if (!made || !(await change(task, { type: "commentDelete", task, comment: made, reply: null }))) return;
    putBack?.();
    said(jira ? tx("Deleted in Jira.") : tx("Deleted on the pull request."));
  };
  said(
    jira ? tx("Posted in Jira as you.") : tx("Posted on the pull request as you."),
    made ? () => void undo() : undefined,
  );
  return receipt;
}

/**
 * Throws the words that wait away, with an Undo. A reply goes back into the box under its comment; a
 * comment of the person's own has none, so `putBack` says where its words go.
 */
export async function discardDraft(
  task: number,
  comment: TaskComment,
  putBack?: (words: string) => void,
): Promise<boolean> {
  const words = comment.draft?.text ?? "";
  if (!(await change(task, { type: "commentDiscard", task, comment: comment.id }))) return false;
  const back = () => {
    if (!comment.text) return putBack?.(words);
    setDraft(draftPlace(comment.id), words);
    setCommentBox(task, { comment: comment.id, mode: "reply" });
  };
  said(comment.text ? tx("The reply is discarded.") : tx("The comment is discarded."), words ? back : undefined);
  return true;
}

/**
 * Whether the words that wait can be posted from the page's box instead. The person's own that have not
 * failed can't be written over there, and a comment that was never posted has nothing to attach.
 */
export const goesToBox = ({ text, draft }: TaskComment) =>
  !!text && draft !== null && (draft.by !== "You" || draft.failed !== null);

/**
 * Puts the words that wait into the box of the page, with the comment they answer. Where there is no box, as in a
 * review, they are changed under the comment. They stay as they are until the new ones are sent.
 */
export function changeDraft(task: number, comment: TaskComment): void {
  const words = comment.draft?.text ?? "";
  if (goesToBox(comment) && focusBox(task)) {
    const { drafts, factory } = useFactory.getState();
    const to = sourceOf(comment);
    // Pressed twice, they are there once.
    if (!drafts[boxPlace(task)]?.includes(words)) rewrite(task, to, words);
    const about = answeredIn(comment) ?? comment;
    const who = authorOf(about, factory?.members ?? []);
    return attach(task, { place: "comment", of: comment.id, who, text: about.text, source: to });
  }
  setDraft(draftPlace(comment.id), words);
  setCommentBox(task, { comment: comment.id, mode: "reply" });
}

const THREAD: Record<TaskThreadStatus, string> = {
  active: "Active",
  pending: "Pending",
  resolved: "Resolved",
  wontFix: "Won't Fix",
  closed: "Closed",
};
const THREADS = Object.keys(THREAD) as TaskThreadStatus[];
const threadWord = (status: TaskThreadStatus) =>
  status === "active" ? t("factory.thread.active") : tx(THREAD[status]);
const isClosed = (status: TaskThreadStatus | null) =>
  status === "resolved" || status === "wontFix" || status === "closed";

/** `undone`: it puts back what the person just changed, so it offers no Undo of its own. */
export async function setThread(
  task: number,
  comment: TaskComment,
  status: TaskThreadStatus,
  undone = false,
): Promise<void> {
  const was = comment.thread;
  if (status === was) return;
  if (!(await change(task, { type: "commentThread", task, comment: comment.id, status }))) return;
  // A resolved thread may have left the view it was resolved in: the way back is with what says so.
  const back = () => {
    const now = commentIn({ task, comment: comment.id })?.comment;
    if (now && was) void setThread(task, now, was, true);
  };
  const undo = undone || !was ? undefined : back;
  if (comment.source === "teamReview") return said(tx`The note is ${threadWord(status)}.`, undo);
  said(
    status === "resolved"
      ? tx("Resolved on the pull request.")
      : status === "active" && isClosed(was)
        ? tx("Reopened on the pull request.")
        : tx`The thread is ${threadWord(status)} on the pull request.`,
    undo,
  );
}

export async function likeComment(task: number, comment: TaskComment): Promise<void> {
  const liked = !comment.liked;
  if (!(await change(task, { type: "commentLike", task, comment: comment.id, liked }))) return;
  said(liked ? tx("Liked on the pull request.") : tx("Your like is taken back."));
}

/** Changes the person's own words where they were posted. */
export async function saveEdit(
  task: number,
  comment: TaskComment,
  reply: string | null,
  text: string,
): Promise<boolean> {
  if (!(await change(task, { type: "commentEdit", task, comment: comment.id, reply, text }))) return false;
  setCommentBox(task, null);
  return true;
}

async function deleteComment(task: number, comment: TaskComment, reply: string | null): Promise<void> {
  const jira = comment.source === "jira";
  const sure = await confirm({
    title: jira ? "Delete Your Comment in Jira?" : "Delete Your Comment on the Pull Request?",
    message: "It is deleted for everybody and can't be brought back.",
    ok: "Delete",
    focusCancel: true,
    icon: "warning",
  });
  if (!sure || !(await change(task, { type: "commentDelete", task, comment: comment.id, reply }))) return;
  said(jira ? tx("Deleted in Jira.") : tx("Deleted on the pull request."));
}

/** The ticket or the pull request a task's comments are written on. */
export function refOf(detail: TaskDetail, source: TaskComment["source"]): { label: string; open: () => void } | null {
  const { card } = detail;
  if (source === "jira") {
    const key = card.ticket ?? card.mirror?.key;
    return key ? { label: key, open: () => void executeAction("factory.ticket.open", key) } : null;
  }
  const all = card.mirror?.pullRequests ?? [];
  const reviewed = card.review && { id: card.review.pullRequest, url: card.review.url };
  const pr = reviewed ?? card.pullRequest ?? all.find((p) => p.status === "active") ?? all[0];
  if (source !== "pullRequest" || !pr) return null;
  return { label: String(pr.id), open: () => void (pr.url && openExternalUrl(pr.url)) };
}

/** "Ida Holm in CRT-733": what a question about the comment is about. */
function aboutOf(detail: TaskDetail, comment: TaskComment, members: readonly Member[]): string {
  const who = authorOf(comment, members);
  const ref = refOf(detail, comment.source)?.label ?? "";
  if (comment.source === "jira") return tx`${who} in ${ref}`;
  return comment.source === "pullRequest" ? tx`${who} on pull request ${ref}` : tx`${who} in the team's review`;
}

export function askAboutComment(detail: TaskDetail, comment: TaskComment, members: readonly Member[]): void {
  const label = aboutOf(detail, comment, members);
  askLeadAbout({ label, text: comment.text, task: detail.card.id, what: "comment" });
}

/** The Lead makes a task of its own of the comment and links the two. */
async function linkedTask(detail: TaskDetail, comment: TaskComment, members: readonly Member[]): Promise<void> {
  const task = detail.card.id;
  const label = aboutOf(detail, comment, members);
  const asked = await change(task, {
    type: "askInTask",
    task,
    text: tx("Please make this a linked task."),
    about: {
      label,
      task,
      ticket: detail.card.ticket ?? null,
      file: comment.path,
      quote: { label, text: comment.text, task },
      place: "comment",
      of: comment.id,
    },
    proof: [],
  });
  if (asked) said(tx("The Lead was asked to make this a linked task."));
}

async function asCriterion(task: number, comment: TaskComment): Promise<void> {
  if (await change(task, { type: "addCriterion", task, text: comment.text, message: null }))
    said(tx("Added to the acceptance criteria."));
}

// ------------------------------------------------------------------------------------- as it is shown

const STATE: Record<
  TaskCommentState,
  { label: string; tone: CommentCardView["state"]["tone"]; mark?: CommentMark | null }
> = {
  new: {
    get label() {
      return t("factory.new");
    },
    tone: "info",
  },
  waitsForYou: { label: "Waits for you", tone: "warn" },
  atWork: { label: "Being worked on", tone: "info", mark: "work" },
  answered: { label: "Answered", tone: "muted" },
  earlier: { label: "Before this task", tone: "muted", mark: null },
  posted: { label: "Posted on the pull request", tone: "muted" },
  repliedToYou: { label: "Replied to you", tone: "info" },
  replyWaits: { label: "Reply waits for you", tone: "warn" },
  done: { label: "Done", tone: "ok" },
  closed: { label: "Closed", tone: "ok" },
};

export function authorOf(c: Pick<TaskComment | TaskCommentReply, "author" | "role">, members: readonly Member[]) {
  if (c.author === "You") return tx("You");
  // The name of somebody outside the team is not a text of ours.
  return c.role ? tx(calledIn(c.author, members)) : c.author;
}

/** Whom an answer under a comment is to: under the person's own, to whoever wrote there last. */
export const answeredIn = (c: TaskComment): TaskComment | TaskCommentReply | undefined =>
  c.own ? c.replies.findLast((r) => !r.own) : c;

/** On somebody else's pull request the person waits for its author, and others review it too. */
const IN_REVIEW: Partial<Record<TaskCommentState, string>> = {
  posted: "Waits for the author",
  new: "From another reviewer",
};

function stateOf(c: TaskComment, review: boolean): CommentCardView["state"] {
  if (c.state === "closed" && c.thread) return { label: threadWord(c.thread), tone: "ok", note: c.doing };
  const theirs = review ? IN_REVIEW[c.state] : undefined;
  if (theirs) return { label: tx(theirs), tone: "muted", note: null, mark: null };
  const { label, tone, mark } = STATE[c.state];
  const word =
    c.state === "posted"
      ? tx(c.source === "jira" ? "Posted in Jira" : label)
      : c.state === "replyWaits" && !c.text
        ? tx("Not posted yet")
        : tx(label);
  const sent =
    c.state === "atWork" && c.sentMs !== null
      ? c.note
        ? tx`Sent to the team. Your note: ${c.note}`
        : tx("Sent to the team.")
      : null;
  // What the team did stands with the words it drafted.
  const told = c.draft && c.draft.by !== "You" ? null : c.doing;
  return { label: word, tone, mark, note: told ?? sent };
}

function whereOf(c: TaskComment): string {
  return c.source === "jira" ? tx("in Jira") : c.source === "pullRequest" ? tx("on the pull request") : tx("here");
}

function moreOf(detail: TaskDetail, c: TaskComment, members: readonly Member[]): CommentAction[] {
  const task = detail.card.id;
  const out: CommentAction[] = [];
  if (c.thread)
    for (const [i, status] of THREADS.entries())
      out.push({
        id: `thread-${status}`,
        label: threadWord(status),
        checked: status === c.thread,
        run: () => void setThread(task, c, status),
        ...(i === 0 ? { heading: c.source === "teamReview" ? tx("Note status") : tx("Thread status") } : {}),
      });
  const rest: CommentAction[] = [];
  if (c.source === "pullRequest" && !c.own)
    rest.push({
      id: "like",
      label: c.liked ? tx("Take Back the Like") : tx("Like"),
      run: () => void likeComment(task, c),
    });
  const lastOwn = c.replies.findLast((r) => r.own);
  if (c.own && c.source !== "teamReview") {
    const edit = () => setCommentBox(task, { comment: c.id, mode: "edit", reply: null });
    rest.push({ id: "edit", label: tx("Edit"), run: edit });
    rest.push({ id: "delete", label: tx("Delete"), danger: true, run: () => void deleteComment(task, c, null) });
  }
  if (lastOwn && c.source !== "teamReview") {
    const edit = () => setCommentBox(task, { comment: c.id, mode: "edit", reply: lastOwn.id });
    rest.push({ id: "editReply", label: tx("Edit Your Reply"), run: edit });
    const remove = () => void deleteComment(task, c, lastOwn.id);
    rest.push({ id: "deleteReply", label: tx("Delete Your Reply"), danger: true, run: remove });
  }
  // A review has no changes of the team's: the file on its card opens the pull request's diff.
  if (c.path !== null && !detail.review)
    rest.push({ id: "line", label: tx("Open the Line in Changes"), run: () => openLine(detail, c) });
  if (isChecked(detail, members)) {
    rest.push({ id: "criterion", label: tx("Add as Criterion"), run: () => void asCriterion(task, c) });
    rest.push({
      id: "linkedTask",
      label: tx("Make This a Linked Task"),
      run: () => void linkedTask(detail, c, members),
    });
  }
  rest.push({ id: "copyText", label: tx("Copy Text"), run: () => void writeClipboardText(c.text) });
  const { url } = c;
  if (url) {
    const copy = async () => {
      await writeClipboardText(url);
      said(tx("The link to the comment is copied."));
    };
    rest.push({ id: "copyLink", label: tx("Copy Link"), run: () => void copy() });
    rest.push({
      id: "open",
      label: c.source === "jira" ? tx("Open in Jira") : tx("Open on the Pull Request"),
      run: () => void openExternalUrl(url),
    });
  }
  if (out.length && rest[0]) rest[0].separatorBefore = true;
  return [...out, ...rest];
}

/** The line where it is read: the task's changes, or the diff of the pull request under review. Lines count from 1. */
function openLine(detail: TaskDetail, c: TaskComment): void {
  const line = c.line === null ? null : c.line + 1;
  if (detail.review)
    return void executeAction("azureDevOps.pullRequest.openDiff", { pr: detail.review.id, path: c.path, line });
  void openTaskSubView(detail.card.id, "changes", { path: c.path ?? undefined, line: line ?? undefined });
}

/** Whether the Lead reads the person's words before they are posted. A review is the person's alone. */
export const isChecked = (detail: TaskDetail, members: readonly Member[]) =>
  !detail.card.mirror && !detail.card.review && members.some((m) => m.role === "lead" && m.state !== "gone");

/** Whether the team can be given the comment. One it asks the person about is with the team already. */
export const canSend = (detail: TaskDetail, c: TaskComment, members: readonly Member[]) =>
  !c.own &&
  c.source !== "teamReview" &&
  c.sentMs === null &&
  c.draft === null &&
  c.state !== "waitsForYou" &&
  isChecked(detail, members);

/** What the Reviewer called the comment the person sent, on a pull request under review. */
function tagOf(detail: TaskDetail, c: TaskComment): CommentCardView["tag"] {
  const thread = /^pr:\d+:(\d+):/.exec(c.id)?.[1];
  const tag = thread && detail.review?.findings.find((f) => f.thread === Number(thread))?.tag;
  if (!tag) return null;
  return { label: tx(TAGS[tag].label), tone: tag === "mustFix" ? "bad" : "info" };
}

/** `reading`: the factory can't be reached, so the comment is only shown. */
export function viewOf(
  detail: TaskDetail,
  c: TaskComment,
  members: readonly Member[],
  open: boolean,
  reading: boolean,
): CommentCardView {
  const task = detail.card.id;
  const ref = refOf(detail, c.source);
  const closed = c.state === "closed" || c.state === "done";
  const idle = !reading && !open && c.draft === null;
  const answers = idle && !closed && (!c.own || c.replies.length > 0);
  const threaded = idle && c.thread !== null;
  return {
    id: c.id,
    source: c.source,
    author: authorOf(c, members),
    role: c.role,
    whenMs: c.atMs,
    ref: ref && {
      ...ref,
      tip: c.source === "jira" ? tx`Written in Jira, on ${ref.label}` : tx`Written on pull request ${ref.label}`,
    },
    file:
      c.path === null
        ? null
        : { path: c.path, line: c.line === null ? null : c.line + 1, open: () => openLine(detail, c) },
    tag:
      c.blocking === true
        ? { label: tx("Blocking"), tone: "warn" }
        : c.blocking === false
          ? { label: tx("Not blocking"), tone: "info" }
          : c.namesYou && !c.own
            ? { label: tx("Mentions you"), tone: "info" }
            : tagOf(detail, c),
    thread: c.thread && {
      status: threadWord(c.thread),
      closed: isClosed(c.thread),
      tip:
        c.source === "teamReview"
          ? tx("The note's status")
          : tx`The thread's status on the pull request: ${threadWord(c.thread)}`,
    },
    body: c.text,
    replies: c.replies.map((r) => ({
      id: r.id,
      author: authorOf(r, members),
      role: r.role,
      whenMs: r.atMs,
      where: whereOf(c),
      body: r.text,
    })),
    state: stateOf(c, detail.review != null),
    replyTip:
      c.source === "teamReview" || !isChecked(detail, members)
        ? undefined
        : c.source === "jira"
          ? tx("Reply in Jira, after the team has checked it")
          : tx("Reply on the pull request, after the team has checked it"),
    reply: answers ? () => openReply(task, c, "reply") : undefined,
    sendToTeam: answers && canSend(detail, c, members) ? () => openReply(task, c, "team") : undefined,
    askLead: answers && c.text ? () => askAboutComment(detail, c, members) : undefined,
    resolve: threaded && !isClosed(c.thread) ? () => void setThread(task, c, "resolved") : undefined,
    reopen: threaded && isClosed(c.thread) ? () => void setThread(task, c, "active") : undefined,
    more: reading || !c.text ? [] : moreOf(detail, c, members),
    openAttached: c.url === null ? undefined : () => void openExternalUrl(c.url!),
  };
}

/** The comment an action names: `{ task?, comment }`; the open task's when it names none. */
export function commentIn(arg: unknown): { task: number; comment: TaskComment } | null {
  const a = arg as { task?: unknown; comment?: unknown } | null;
  const { details, openTask } = useFactory.getState();
  const task = typeof a?.task === "number" ? a.task : openTask;
  if (task === null || typeof a?.comment !== "string") return null;
  const comment = details.get(task)?.comments?.find((c) => c.id === a.comment);
  return comment ? { task, comment } : null;
}
