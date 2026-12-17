/**
 * Comment threads on documents and code, and what can change them. A thread's first message
 * goes to Claude when its text starts with `@Claude` (checked on the stored text, never on the
 * UI); without the tag it is a plain comment kept as a draft, which can still be sent later.
 * Pure: the store applies these reducers and persists the result.
 */

/** `@Claude` at the start of the stored text, case-insensitive, as a whole word. */
const CLAUDE_TAG = /^\s*@claude\b/i;

/** Whether a comment with this text goes to Claude. */
export function goesToClaude(text: string): boolean {
  return CLAUDE_TAG.test(text);
}

/**
 * Whether `thread` is a conversation with Claude: it was asked, or has answered. A reply there
 * goes to Claude without `@Claude`, as a reply does in a thread on a Claude artifact.
 */
export function withClaude(thread: Pick<CommentThread, "messages">): boolean {
  return thread.messages.some((m) => m.author === "claude" || (m.author === "user" && goesToClaude(m.text)));
}

/** Whether a reply the user writes in `thread` goes to Claude. */
export function replyGoesToClaude(thread: Pick<CommentThread, "messages">, text: string): boolean {
  return goesToClaude(text) || withClaude(thread);
}

/** Length of the leading `@Claude` tag (with the whitespace before it), 0 when there is none. */
export function claudeTagLength(text: string): number {
  return CLAUDE_TAG.exec(text)?.[0].length ?? 0;
}

/** The comment without its leading `@Claude` tag, for messages and lists. */
export function withoutClaudeTag(text: string): string {
  return text.slice(claudeTagLength(text)).trim();
}

/**
 * A quote in a document's text (W3C TextQuoteSelector with a TextPositionSelector's offsets):
 * the quoted words and some text on each side, which find the words again after edits.
 */
export interface TextQuote {
  exact: string;
  prefix: string;
  suffix: string;
  /** UTF-16 offsets of `exact` in the text when it was quoted. */
  start: number;
  end: number;
}

/** What kind of block a block, spot or area comment is on. */
export type BlockKind = "paragraph" | "heading" | "listItem" | "tableRow" | "code" | "diagram" | "image";

/** The block a spot or area is on: its text (diagrams have some) or its image, and its position. */
export interface BlockRef {
  quote: TextQuote | null;
  image?: string;
  /** Index among the document's blocks of the same kind, the fallback when the text is gone. */
  index: number;
}

export type CommentTarget =
  /** Words, a sentence or a whole block of a rendered document. */
  | { kind: "text"; quote: TextQuote; block?: BlockKind }
  /** A spot on a block (a diagram or image): fractions of its box. */
  | { kind: "pin"; block: BlockRef; blockKind?: BlockKind; fx: number; fy: number }
  /** An area of a block, as fractions of its box. */
  | { kind: "area"; block: BlockRef; blockKind?: BlockKind; fx: number; fy: number; fw: number; fh: number }
  /** Lines of code (0-based, inclusive), with the last line's text and the lines around it. */
  | { kind: "line"; start: number; end: number; text: string; before: string; after: string };

export interface CommentMessage {
  id: string;
  author: "user" | "claude";
  text: string;
  at: number;
  /** Numbered choices Claude offered (it asks the user back). */
  choices?: string[];
  /** The index of the choice the user picked. */
  chosen?: number;
  /** On a ticket's thread: an acceptance criterion Claude suggests (Add as criterion). */
  criterion?: string;
  /** The user added `criterion` to the ticket's local copy. */
  criterionAdded?: boolean;
  /** Claude wrote it beside the chat, whose conversation doesn't have it. */
  aside?: boolean;
}

/**
 * - `draft`: a plain comment (no `@Claude`), saved on the text and not sent;
 * - `sent`: sent to Claude, no reply yet (`aside` while it is being answered beside the chat);
 * - `replied`: Claude answered in the thread;
 * - `resolved`: done; `reopenTo` is what Reopen goes back to.
 */
export type ThreadStatus = "draft" | "sent" | "replied" | "resolved";

/** What Claude changed in the file while handling the comment. */
export interface ClaudeChange {
  added: number;
  removed: number;
  /** Inserted lines of the file after the change, 0-based `[start, end)`. */
  inserted: { start: number; end: number }[];
}

export interface CommentThread {
  id: string;
  /** Absolute path of the file. */
  path: string;
  target: CommentTarget;
  /** Headings above the anchor, outermost first (rendered documents). */
  section: string[];
  messages: CommentMessage[];
  status: ThreadStatus;
  /** Sent, and being answered beside the chat: it isn't in the chat's queue. */
  aside?: boolean;
  reopenTo?: Exclude<ThreadStatus, "resolved">;
  /** Short text after "Resolved ·". */
  summary?: string;
  change?: ClaudeChange;
  createdAt: number;
  updatedAt: number;
}

export type ThreadAction =
  | { type: "load"; threads: CommentThread[] }
  | { type: "add"; thread: CommentThread }
  | { type: "reply"; id: string; message: CommentMessage }
  | { type: "send"; ids: string[]; at: number }
  /** Sending failed: back to drafts. */
  | { type: "unsend"; ids: string[]; at: number }
  | { type: "claudeReply"; id: string; message: CommentMessage }
  /** Sent threads are being answered beside the chat, or (`on` false) wait for the chat. */
  | { type: "aside"; ids: string[]; on: boolean }
  /** Claude's note beside the chat that the comment goes on to it: no answer yet. */
  | { type: "handOn"; id: string; message: CommentMessage }
  | { type: "choose"; id: string; messageId: string; index: number; at: number }
  | { type: "criterionAdded"; id: string; messageId: string; at: number }
  | { type: "resolve"; id: string; summary?: string; at: number }
  | { type: "reopen"; id: string; at: number }
  | { type: "retarget"; id: string; target: CommentTarget; section?: string[]; at: number }
  | { type: "change"; id: string; change: ClaudeChange | undefined }
  | { type: "remove"; id: string };

function update(threads: CommentThread[], id: string, f: (t: CommentThread) => CommentThread): CommentThread[] {
  let changed = false;
  const next = threads.map((t) => {
    if (t.id !== id) return t;
    changed = true;
    return f(t);
  });
  return changed ? next : threads;
}

export function reduceThreads(threads: CommentThread[], action: ThreadAction): CommentThread[] {
  switch (action.type) {
    case "load":
      return action.threads;
    case "add":
      return threads.some((t) => t.id === action.thread.id) ? threads : [...threads, action.thread];
    case "reply":
      return update(threads, action.id, (t) => {
        const toClaude = action.message.author === "user" && replyGoesToClaude(t, action.message.text);
        const status: ThreadStatus = toClaude ? "sent" : t.status === "resolved" ? (t.reopenTo ?? "draft") : t.status;
        return { ...t, messages: [...t.messages, action.message], status, updatedAt: action.message.at };
      });
    case "send":
      return threads.map((t) =>
        action.ids.includes(t.id) && t.status !== "sent" ? { ...t, status: "sent", updatedAt: action.at } : t,
      );
    case "unsend":
      return threads.map((t) =>
        action.ids.includes(t.id) && t.status === "sent"
          ? { ...t, status: "draft", aside: undefined, updatedAt: action.at }
          : t,
      );
    case "claudeReply":
      return update(threads, action.id, (t) => ({
        ...t,
        messages: [...t.messages, action.message],
        status: "replied",
        aside: undefined,
        updatedAt: action.message.at,
      }));
    case "aside":
      return threads.map((t) =>
        action.ids.includes(t.id) && t.status === "sent" ? { ...t, aside: action.on || undefined } : t,
      );
    case "handOn":
      return update(threads, action.id, (t) => ({
        ...t,
        messages: [...t.messages, action.message],
        updatedAt: action.message.at,
      }));
    case "choose":
      return update(threads, action.id, (t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === action.messageId && m.choices && action.index >= 0 && action.index < m.choices.length
            ? { ...m, chosen: action.index }
            : m,
        ),
        status: "sent",
        updatedAt: action.at,
      }));
    case "criterionAdded":
      return update(threads, action.id, (t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === action.messageId && m.criterion ? { ...m, criterionAdded: true } : m,
        ),
        updatedAt: action.at,
      }));
    case "resolve":
      return update(threads, action.id, (t) =>
        t.status === "resolved"
          ? t
          : {
              ...t,
              status: "resolved",
              reopenTo: t.status,
              summary: action.summary ?? t.summary,
              updatedAt: action.at,
            },
      );
    case "reopen":
      return update(threads, action.id, (t) =>
        t.status !== "resolved"
          ? t
          : { ...t, status: t.reopenTo ?? "draft", reopenTo: undefined, summary: undefined, updatedAt: action.at },
      );
    case "retarget":
      return update(threads, action.id, (t) => ({
        ...t,
        target: action.target,
        section: action.section ?? t.section,
        updatedAt: action.at,
      }));
    case "change":
      return update(threads, action.id, (t) => ({ ...t, change: action.change }));
    case "remove":
      return threads.filter((t) => t.id !== action.id);
  }
}

export const isOpen = (t: CommentThread) => t.status !== "resolved";

export function openCount(threads: readonly CommentThread[], path?: string): number {
  return threads.filter((t) => isOpen(t) && (path === undefined || t.path === path)).length;
}

/** Plain comments not sent to Claude, which "Send N drafts to Claude" sends together. */
export function drafts(threads: readonly CommentThread[]): CommentThread[] {
  return threads.filter((t) => t.status === "draft");
}

/** Threads grouped by file, files in name order, threads by position then age. */
export function groupByFile(threads: readonly CommentThread[]): { path: string; threads: CommentThread[] }[] {
  const by = new Map<string, CommentThread[]>();
  for (const t of threads) by.set(t.path, [...(by.get(t.path) ?? []), t]);
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, list]) => ({
      path,
      threads: [...list].sort((a, b) => targetOrder(a) - targetOrder(b) || a.createdAt - b.createdAt),
    }));
}

function targetOrder(t: CommentThread): number {
  const g = t.target;
  if (g.kind === "text") return g.quote.start;
  if (g.kind === "line") return g.start;
  return g.block.quote?.start ?? g.block.index;
}

/** The quoted text a thread is on, for cards, lists and the message to Claude. */
export function quoteOf(t: CommentThread): string {
  const g = t.target;
  if (g.kind === "text") return g.quote.exact;
  if (g.kind === "line") return g.text.trim();
  return g.block.quote?.exact ?? g.block.image ?? "";
}

/** Shortens `text` to `max` characters at a word boundary, with an ellipsis. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The first message's text, without the tag. */
export function commentText(t: CommentThread): string {
  return withoutClaudeTag(t.messages[0]?.text ?? "");
}

let seq = 0;

/** A new id, unique in this window and across restarts. */
export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A side answer doesn't outlive the window that asked: the comment can be sent again. */
function unanswered(t: CommentThread): CommentThread {
  if (!t.aside) return t;
  const replied = t.messages.some((m) => m.author === "claude");
  return { ...t, aside: undefined, status: t.status === "sent" ? (replied ? "replied" : "draft") : t.status };
}

/** Validates threads read from storage, dropping malformed ones. */
export function parseThreads(json: string | null): CommentThread[] {
  if (!json) return [];
  try {
    const data = JSON.parse(json) as { version?: number; threads?: unknown };
    if (!Array.isArray(data.threads)) return [];
    const threads = data.threads.filter(
      (t): t is CommentThread =>
        !!t &&
        typeof t === "object" &&
        typeof (t as CommentThread).id === "string" &&
        typeof (t as CommentThread).path === "string" &&
        Array.isArray((t as CommentThread).messages) &&
        !!(t as CommentThread).target,
    );
    return threads.map(unanswered);
  } catch {
    return [];
  }
}

export function serializeThreads(threads: readonly CommentThread[]): string {
  return JSON.stringify({ version: 1, threads });
}
