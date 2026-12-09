/**
 * Comments that go to Claude: the message a thread becomes in the agent's queue (file, section,
 * quote, comment and the thread id it replies to with `comment_reply`), the replies coming back,
 * and what Claude changed in the file meanwhile (+N lines, Show diff, Undo).
 */
import { executeActionOrThrow } from "@/platform/actions";
import { editorsFor } from "@/editor/api";
import { openDiff } from "@/features/vcs/diffInput";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { basename, relativePath, useProject } from "@/platform/project";
import { maybeEditorService, notifications } from "@/workbench/contributions";
import {
  type ClaudeChange,
  type CommentThread,
  clip,
  commentText,
  goesToClaude,
  newId,
  quoteOf,
  withoutClaudeTag,
} from "./model";
import { dispatch, setActive, setAfterText, setBaseText, snapshotOf, threadById, useComments } from "./store";

/** The kind of diff context for "Show diff" (its tab gets the thread like any diff of the file). */
export const CLAUDE_CHANGE_DIFF = "comments.claudeChange";

/** The thread's place, as the agent panel's card and the message name it: "file › section". */
export function anchorLabel(t: CommentThread): string {
  const file = basename(t.path);
  if (t.target.kind === "line") {
    const line = t.target.end + 1;
    return tx`${file} › line ${line}`;
  }
  return t.section.length ? [file, ...t.section].join(" › ") : file;
}

function displayPath(path: string): string {
  const root = useProject.getState().project?.root;
  return root ? relativePath(root, path) : path;
}

/** How Claude should handle a comment: through the IDE, and answer in the thread. */
function instructions(ids: string[]): string {
  const reply =
    ids.length === 1
      ? `reply in the thread with comment_reply (threadId "${ids[0]}")`
      : `reply in each thread with comment_reply, using its threadId`;
  return (
    `Handle this through the IDE's tools (edit the file; to rename a symbol use rename_refactoring so every usage ` +
    `changes), then ${reply} in a line or two saying what you did. If the user has to decide something, ask in ` +
    `the reply and pass numbered choices.`
  );
}

function threadBlock(t: CommentThread, text: string): string {
  const where = t.target.kind === "line" ? `line ${t.target.end + 1}` : t.section.join(" › ");
  const quote = clip(quoteOf(t), 400);
  return [
    `Comment on ${displayPath(t.path)}${where ? ` › ${where}` : ""} (thread ${t.id}):`,
    quote ? `> ${quote}` : "",
    text,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The message for threads sent together (one, or the drafts of "Send N drafts to Claude"). */
export function claudeMessage(threads: readonly CommentThread[], texts?: readonly string[]): string {
  const blocks = threads.map((t, i) => threadBlock(t, texts?.[i] ?? commentText(t)));
  return [...blocks, instructions(threads.map((t) => t.id))].join("\n\n");
}

/** The agent panel's quoted card for each thread: "file › section", the quote and the file. */
function contextOf(t: CommentThread) {
  // The agent panel's lines are 1-based, as its labels show them.
  const line = t.target.kind === "line" ? { startLine: t.target.start + 1, endLine: t.target.end + 1 } : {};
  return { label: anchorLabel(t), path: t.path, body: clip(quoteOf(t), 400), ...line };
}

/** The file's current text: the open editor's (unsaved edits included) or the file on disk. */
export async function currentText(path: string): Promise<string | null> {
  const open = editorsFor(path)[0];
  if (open) return open.view.state.doc.toString();
  return call(commands.fsReadText(path)).catch(() => null);
}

async function enqueue(threads: CommentThread[], text: string) {
  await executeActionOrThrow("agents.enqueue", {
    text,
    context: threads.map(contextOf),
    preferSessionForPath: threads[0]?.path,
    origin: "comment",
  });
}

function failed(error: unknown) {
  notifications().notify({
    level: "error",
    title: tx("Couldn't send the comment to Claude"),
    body: error instanceof Error ? error.message : String(error),
  });
}

/** Sends threads to Claude in one message; drafts that fail to send stay drafts. */
export async function sendToClaude(ids: readonly string[], texts?: readonly string[]): Promise<boolean> {
  const threads = ids.map(threadById).filter((t): t is CommentThread => !!t);
  if (!threads.length) return false;
  const before = new Map(threads.map((t) => [t.id, t.status]));
  const bases = await Promise.all(threads.map((t) => currentText(t.path)));
  threads.forEach((t, i) => {
    const base = bases[i];
    if (base != null) setBaseText(t.id, base);
  });
  dispatch({ type: "send", ids: threads.map((t) => t.id), at: Date.now() });
  try {
    await enqueue(threads, claudeMessage(threads, texts));
    return true;
  } catch (e) {
    // Nothing reached Claude: drafts stay drafts.
    dispatch({
      type: "unsend",
      ids: threads.filter((t) => before.get(t.id) === "draft").map((t) => t.id),
      at: Date.now(),
    });
    failed(e);
    return false;
  }
}

/** A reply the user wrote in a thread; one starting with `@Claude` goes to Claude too. */
export async function replyInThread(id: string, text: string): Promise<void> {
  const t = threadById(id);
  if (!t) return;
  const message = { id: newId("m"), author: "user" as const, text, at: Date.now() };
  dispatch({ type: "reply", id, message });
  if (goesToClaude(text)) {
    const base = await currentText(t.path);
    if (base !== null) setBaseText(id, base);
    try {
      await enqueue([t], claudeMessage([t], [withoutClaudeTag(text)]));
    } catch (e) {
      failed(e);
    }
  }
}

/** The user picked choice `index` of Claude's question: it goes back to Claude as the answer. */
export async function chooseInThread(id: string, messageId: string, index: number): Promise<void> {
  const t = threadById(id);
  const m = t?.messages.find((x) => x.id === messageId);
  const choice = m?.choices?.[index];
  if (!t || !m || choice === undefined || m.chosen !== undefined) return;
  dispatch({ type: "choose", id, messageId, index, at: Date.now() });
  const text =
    `On comment thread ${t.id} you asked: ${clip(m.text, 300)}\n` +
    `The user chose ${index + 1}: ${choice}\n\n${instructions([t.id])}`;
  try {
    await enqueue([t], text);
  } catch (e) {
    failed(e);
  }
}

export interface ReplyRequest {
  threadId: string;
  text: string;
  choices?: string[];
  taskId?: string | null;
  /** On a ticket's thread: a criterion to offer as Add as criterion. */
  criterion?: string | null;
}

/** `comment_reply` from an agent: the reply goes into the thread, and its card opens. */
export async function receiveReply(r: ReplyRequest): Promise<void> {
  const t = threadById(r.threadId);
  if (!t) throw new Error(tx`No comment thread ${r.threadId} in this project`);
  const choices = r.choices?.filter((c) => c.trim()) ?? [];
  const criterion = r.criterion?.trim();
  dispatch({
    type: "claudeReply",
    id: t.id,
    message: {
      id: newId("m"),
      author: "claude",
      text: r.text,
      at: Date.now(),
      ...(choices.length ? { choices } : {}),
      ...(criterion ? { criterion } : {}),
    },
  });
  // Don't take the card away from a comment the user is writing.
  const writing = useComments.getState().composers.some((c) => c.text.trim() && !/^\s*@claude\s*$/i.test(c.text));
  if (!writing) setActive(t.id);
  await recordChange(t.id);
}

/** Lines changed between `base` and `after`. */
export async function changeBetween(base: string, after: string): Promise<ClaudeChange | undefined> {
  if (base === after) return undefined;
  const hunks = await commands.vcsDiffHunks(base, after);
  let added = 0;
  let removed = 0;
  const inserted: ClaudeChange["inserted"] = [];
  for (const h of hunks) {
    removed += h.oldLines;
    if (h.kind !== "deleted" && h.lines > 0) {
      added += h.lines;
      inserted.push({ start: h.start, end: h.start + h.lines });
    }
  }
  return added || removed ? { added, removed, inserted } : undefined;
}

async function recordChange(id: string) {
  const t = threadById(id);
  const snap = snapshotOf(id);
  if (!t || !snap) return;
  const after = await currentText(t.path);
  if (after === null) return;
  setAfterText(id, after);
  try {
    dispatch({ type: "change", id, change: await changeBetween(snap.base, after) });
  } catch {
    /* no diff available (no backend): the thread just has no change line */
  }
}

/** "Show diff": the file before Claude's change against now. */
export async function showChange(id: string): Promise<void> {
  const t = threadById(id);
  const snap = snapshotOf(id);
  if (!t || !snap) return;
  const file = basename(t.path);
  await openDiff(
    {
      path: t.path,
      left: { type: "text", text: snap.base, label: tx("Before Claude's change") },
      right: { type: "worktree" },
      title: tx`${file} · Claude's changes`,
      context: { kind: CLAUDE_CHANGE_DIFF, threadId: id },
    },
    { preview: false },
  );
}

/** Undo is offered while the file is still as Claude left it. */
export function canUndoChange(id: string): boolean {
  const snap = snapshotOf(id);
  return !!snap?.after && snap.after !== snap.base;
}

/** "Undo": puts the file back as it was when the comment was sent, in its editor (undoable there). */
export async function undoChange(id: string): Promise<void> {
  const t = threadById(id);
  const snap = snapshotOf(id);
  if (!t || !snap?.after) return;
  const now = await currentText(t.path);
  if (now !== snap.after) {
    notifications().notify({
      level: "warning",
      title: tx("The file changed since Claude's edit"),
      body: tx("Undo it in the editor or from Local History instead."),
    });
    return;
  }
  let view = editorsFor(t.path)[0]?.view;
  if (!view) {
    await maybeEditorService()?.openFile(t.path, { focus: false });
    view = editorsFor(t.path)[0]?.view;
  }
  if (!view) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: snap.base } });
  setAfterText(id, snap.base);
  dispatch({ type: "change", id, change: undefined });
}

/** The Jira feature's action that adds a criterion to a ticket's local copy: `{ path, text, onDone }`. */
const ADD_CRITERION_ACTION = "jira.ticket.addCriterion";

/** Add as criterion: the suggested criterion goes into the ticket's acceptance criteria, locally. */
export async function addSuggestedCriterion(id: string, messageId: string): Promise<void> {
  const t = threadById(id);
  const m = t?.messages.find((x) => x.id === messageId);
  if (!t || !m?.criterion) return;
  let added = false;
  await executeActionOrThrow(ADD_CRITERION_ACTION, {
    path: t.path,
    text: m.criterion,
    onDone: (ok: boolean) => (added = ok),
  }).catch(() => undefined);
  if (added) dispatch({ type: "criterionAdded", id, messageId, at: Date.now() });
}
