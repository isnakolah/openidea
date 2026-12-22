/**
 * What the person does with a comment of a task, and the comment as its card shows it. Words for
 * Jira and for a pull request wait as a draft: only `postDraft` sends them out.
 */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { tx } from "@/platform/i18n";
import type {
  FactoryAction,
  FactoryReceipt,
  Member,
  TaskComment,
  TaskCommentReply,
  TaskCommentState,
  TaskDetail,
  TaskThreadStatus,
} from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { askLeadAbout } from "../board/leadAsk";
import { act, loadTask, setDraft, useFactory } from "../store";
import { openTaskSubView } from "../task/taskViews";
import type { CommentAction, CommentCardView, CommentMark } from "./CommentCard";
import { calledIn } from "./mentions";

/** What is open under a comment: an answer to its writer, a note for the team, or own words to change. */
export type CommentBox =
  | { comment: string; mode: "reply" | "team" }
  | { comment: string; mode: "edit"; reply: string | null };

/** The one box that is open, by task. */
export const useCommentBox = create<{ boxes: Readonly<Record<number, CommentBox | null>> }>(() => ({ boxes: {} }));

export const setCommentBox = (task: number, box: CommentBox | null) =>
  useCommentBox.setState((s) => ({ boxes: { ...s.boxes, [task]: box } }));

/** Where the unsent words under a comment are kept. */
export const draftPlace = (comment: string) => `comment:${comment}`;

// ------------------------------------------------------------------------------------- what the person does

const said = (title: string) => notifications().notify({ level: "info", title, userInitiated: true });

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

export const discardDraft = (task: number, comment: TaskComment) =>
  change(task, { type: "commentDiscard", task, comment: comment.id });

/** Puts the words that wait back into a box. They stay as they are until the new ones are sent. */
export function changeDraft(task: number, comment: TaskComment): void {
  setDraft(draftPlace(comment.id), comment.draft?.text ?? "");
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
const isClosed = (status: TaskThreadStatus | null) =>
  status === "resolved" || status === "wontFix" || status === "closed";

export async function setThread(task: number, comment: TaskComment, status: TaskThreadStatus): Promise<void> {
  if (status === comment.thread) return;
  if (!(await change(task, { type: "commentThread", task, comment: comment.id, status }))) return;
  if (comment.source === "teamReview") return said(tx`The note is ${tx(THREAD[status])}.`);
  said(
    status === "resolved"
      ? tx("Resolved on the pull request.")
      : status === "active" && isClosed(comment.thread)
        ? tx("Reopened on the pull request.")
        : tx`The thread is ${tx(THREAD[status])} on the pull request.`,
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
    return key ? { label: key, open: () => void executeAction("jira.ticket.openByKey", key) } : null;
  }
  const all = card.mirror?.pullRequests ?? [];
  const pr = card.pullRequest ?? all.find((p) => p.status === "active") ?? all[0];
  if (source !== "pullRequest" || !pr) return null;
  return { label: String(pr.id), open: () => void (pr.url && openExternalUrl(pr.url)) };
}

export function askAboutComment(detail: TaskDetail, comment: TaskComment, members: readonly Member[]): void {
  const who = authorOf(comment, members);
  const ref = refOf(detail, comment.source)?.label ?? "";
  askLeadAbout({
    label:
      comment.source === "jira"
        ? tx`${who} in ${ref}`
        : comment.source === "pullRequest"
          ? tx`${who} on pull request ${ref}`
          : tx`${who} in the team's review`,
    text: comment.text,
    task: detail.card.id,
  });
}

// ------------------------------------------------------------------------------------- the card

const STATE: Record<
  TaskCommentState,
  { label: string; tone: CommentCardView["state"]["tone"]; mark?: CommentMark | null }
> = {
  new: { label: "New", tone: "info" },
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

function stateOf(c: TaskComment): CommentCardView["state"] {
  if (c.state === "closed" && c.thread) return { label: tx(THREAD[c.thread]), tone: "ok", note: c.doing };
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

function moreOf(task: number, c: TaskComment): CommentAction[] {
  const out: CommentAction[] = [];
  if (c.thread)
    for (const [i, status] of THREADS.entries())
      out.push({
        id: `thread-${status}`,
        label: tx(THREAD[status]),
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
  if (c.path !== null)
    rest.push({ id: "line", label: tx("Open the Line in Changes"), run: () => openLine(task, c) });
  const { url } = c;
  if (url) {
    const copy = async () => {
      await writeClipboardText(url);
      said(tx("The link to the comment is copied."));
    };
    rest.push({ id: "copyLink", label: tx("Copy Link"), run: () => void copy() });
    rest.push({
      id: "open",
      label: c.source === "jira" ? tx("Open in Jira") : tx("Open in Azure DevOps"),
      run: () => void openExternalUrl(url),
    });
  } else rest.push({ id: "copyText", label: tx("Copy Text"), run: () => void writeClipboardText(c.text) });
  if (out.length && rest[0]) rest[0].separatorBefore = true;
  return [...out, ...rest];
}

/** The changes view counts lines from 1, as people read them. */
const openLine = (task: number, c: TaskComment) =>
  void openTaskSubView(task, "changes", { path: c.path ?? undefined, line: c.line === null ? undefined : c.line + 1 });

/** Whether the Lead reads the person's words before they are posted. */
export const isChecked = (detail: TaskDetail, members: readonly Member[]) =>
  !detail.card.mirror && members.some((m) => m.role === "lead" && m.state !== "gone");

/** `reading`: the factory can't be reached, so the card only shows. */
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
        : { path: c.path, line: c.line === null ? null : c.line + 1, open: () => openLine(task, c) },
    tag:
      c.blocking === true
        ? { label: tx("Blocking"), tone: "warn" }
        : c.blocking === false
          ? { label: tx("Not blocking"), tone: "info" }
          : c.namesYou && !c.own
            ? { label: tx("Mentions you"), tone: "info" }
            : null,
    thread: c.thread && {
      status: tx(THREAD[c.thread]),
      closed: isClosed(c.thread),
      tip:
        c.source === "teamReview"
          ? tx("The note's status")
          : tx`The thread's status on the pull request: ${tx(THREAD[c.thread])}`,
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
    state: stateOf(c),
    replyTip:
      c.source === "teamReview" || !isChecked(detail, members)
        ? undefined
        : c.source === "jira"
          ? tx("Reply in Jira, after the team has checked it")
          : tx("Reply on the pull request, after the team has checked it"),
    reply: answers ? () => openReply(task, c, "reply") : undefined,
    sendToTeam:
      answers && !c.own && c.source !== "teamReview" && c.sentMs === null && isChecked(detail, members)
        ? () => openReply(task, c, "team")
        : undefined,
    askLead: answers && c.text ? () => askAboutComment(detail, c, members) : undefined,
    resolve: threaded && !isClosed(c.thread) ? () => void setThread(task, c, "resolved") : undefined,
    reopen: threaded && isClosed(c.thread) ? () => void setThread(task, c, "active") : undefined,
    more: reading || !c.text ? [] : moreOf(task, c),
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
