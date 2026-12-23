/** What the person does with a task's comments, applied to the current scene. Nothing leaves the browser. */
import type {
  FactoryAction,
  FactorySnapshot,
  TaskComment,
  TaskCommentDraft,
  TaskCommentReply,
  TaskDetail,
} from "@/platform/ipc";
import { now } from "../shared/format";
import { message } from "./table";

let made = 0;

export const comment = (
  id: string,
  source: TaskComment["source"],
  author: string,
  atMs: number | null,
  text: string,
  over: Partial<TaskComment> = {},
): TaskComment => ({
  id,
  source,
  author,
  role: null,
  atMs,
  text,
  url: null,
  path: null,
  line: null,
  blocking: null,
  thread: source === "jira" ? null : "active",
  replies: [],
  own: false,
  liked: false,
  namesYou: false,
  state: "new",
  sentMs: null,
  note: null,
  doing: null,
  done: false,
  decision: null,
  requests: [],
  draft: null,
  ...over,
});

export const draftOf = (text: string, over: Partial<TaskCommentDraft> = {}): TaskCommentDraft => ({
  id: `draft-${++made}`,
  by: "You",
  role: null,
  text,
  atMs: now(),
  request: null,
  checked: { by: "Lead", fine: true, note: "Nothing in it is wrong." },
  postingMs: null,
  failed: null,
  ...over,
});

const replyOf = (text: string, over: Partial<TaskCommentReply> = {}): TaskCommentReply => ({
  id: `reply-${++made}`,
  author: "You",
  role: null,
  atMs: now(),
  text,
  own: true,
  ...over,
});

const isClosed = (c: TaskComment) => c.thread === "resolved" || c.thread === "wontFix" || c.thread === "closed";

/** As the factory settles it: what the comment is to the person now. */
function settled(c: TaskComment, answered = false): TaskComment {
  const state = (): TaskComment["state"] => {
    if (c.draft) return "replyWaits";
    if (isClosed(c)) return "closed";
    if (c.decision && !answered) return "waitsForYou";
    if (c.own) return "posted";
    if (c.replies.length) return "answered";
    return c.sentMs === null ? "new" : "atWork";
  };
  return { ...c, state: state() };
}

/** The Lead reads the person's words on the team's own work only. */
const unread = (detail: TaskDetail): Partial<TaskCommentDraft> =>
  detail.review || detail.card.mirror ? { checked: null } : {};

/** One change of a comment; null when it is gone. */
function changed(detail: TaskDetail, c: TaskComment, action: FactoryAction): TaskComment | null {
  switch (action.type) {
    case "commentReply":
      return c.source === "teamReview"
        ? { ...c, replies: [...c.replies, replyOf(action.text)] }
        : { ...c, draft: draftOf(action.text, unread(detail)) };
    case "commentSend":
      return { ...c, sentMs: now(), note: action.note };
    case "commentPost": {
      if (!c.draft) return c;
      const { text } = c.draft;
      if (!c.text) return { ...c, draft: null, text, atMs: now() };
      const thread = action.resolve ? "resolved" : c.thread;
      return { ...c, draft: null, thread, replies: [...c.replies, replyOf(text)] };
    }
    case "commentDiscard":
      return c.text ? { ...c, draft: null } : null;
    case "commentThread":
      return { ...c, thread: action.status };
    case "commentLike":
      return { ...c, liked: action.liked };
    case "commentEdit":
      if (action.reply === null) return { ...c, text: action.text };
      return { ...c, replies: c.replies.map((r) => (r.id === action.reply ? { ...r, text: action.text } : r)) };
    case "commentDelete":
      return action.reply === null ? null : { ...c, replies: c.replies.filter((r) => r.id !== action.reply) };
    default:
      return c;
  }
}

/** The task after `action`, and the id of what it made. */
function applied(detail: TaskDetail, action: FactoryAction): { detail: TaskDetail; made: string | null } {
  const comments = detail.comments ?? [];
  if (action.type === "commentWrite") {
    const id = `new:${++made}`;
    const thread = action.source === "jira" ? null : ("active" as const);
    const draft = draftOf(action.text, unread(detail));
    const written = comment(id, action.source, "You", null, "", { own: true, thread, draft });
    return { detail: { ...detail, comments: [...comments, settled(written)] }, made: id };
  }
  if (!("comment" in action) || typeof action.comment !== "string") return { detail, made: null };
  const { comment: id } = action;
  if (!comments.some((c) => c.id === id)) throw new Error("The comment is gone");
  const next = comments.flatMap((c) => {
    if (c.id !== id) return c;
    const after = changed(detail, c, action);
    return after ? settled(after) : [];
  });
  return { detail: { ...detail, comments: next }, made: null };
}

type Tasks = Record<number, TaskDetail> | undefined;

/** A change of a task's comments; null for every other change. */
export function onComment(tasks: Tasks, action: FactoryAction): { task: number; made: string | null } | null {
  if (!action.type.startsWith("comment") || !("task" in action) || typeof action.task !== "number") return null;
  const { task } = action;
  const detail = tasks?.[task];
  if (!tasks || !detail) throw new Error(`The sample has no task ${task}`);
  const next = applied(detail, action);
  tasks[task] = next.detail;
  return { task, made: next.made };
}

/** An answered question stays in its task, with what the person answered. */
export function keepAnswer(
  tasks: Tasks,
  factory: FactorySnapshot,
  action: Extract<FactoryAction, { type: "decide" }>,
): void {
  const asked = factory.decisions.find((d) => d.id === action.decision);
  const detail = asked?.task == null ? undefined : tasks?.[asked.task];
  if (!tasks || !asked || !detail) return;
  const answer = action.note ?? asked.options.find((o) => o.id === action.option)?.label ?? action.option;
  const { id: task } = detail.card;
  const said = message(`answer-${asked.id}`, "You", now(), answer, { task, kind: "decision", decision: asked.id });
  tasks[task] = {
    ...detail,
    comments: detail.comments?.map((c) => (c.decision === asked.id ? settled({ ...c, doing: null }, true) : c)),
    decisions: [
      ...detail.decisions.filter((d) => d.id !== asked.id),
      { ...asked, state: "answered", answer: action.note ?? action.option, answeredMs: now() },
    ],
    messages: [...detail.messages, said],
  };
}
