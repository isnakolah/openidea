/**
 * Comments answered beside the chat: what Claude is asked about a comment while the chat's own
 * turn goes on, and what its answer means. A side answer has no tools, so the question carries
 * the text around the comment; a comment that needs the file changed (or more read than that)
 * comes back marked for the chat's queue.
 */
import { type CommentThread, quoteOf, withoutClaudeTag } from "./model";

/** Starts an answer that hands the comment to the chat. */
const FOR_CHAT = "[chat]";

/** How much of the file goes with the question: whole when shorter, else a window on the comment. */
const EXCERPT_CHARS = 12_000;

/** Offset in `source` of what the thread is on; null when its words aren't in the file as written. */
function offsetOf(t: CommentThread, source: string): number | null {
  if (t.target.kind === "line") {
    let at = 0;
    for (let line = 0; line < t.target.start; line++) {
      const next = source.indexOf("\n", at);
      if (next < 0) break;
      at = next + 1;
    }
    return at;
  }
  // Rendered words can differ from the source (emphasis, links): the section's heading is near enough.
  for (const text of [quoteOf(t), t.section.at(-1)]) {
    const at = text ? source.indexOf(text) : -1;
    if (at >= 0) return at;
  }
  return null;
}

/** The file's text around the comment, cut at line ends. */
export function excerpt(t: CommentThread, source: string): string {
  if (source.length <= EXCERPT_CHARS) return source;
  const at = offsetOf(t, source) ?? 0;
  const from = Math.max(0, Math.min(at - EXCERPT_CHARS / 2, source.length - EXCERPT_CHARS));
  const start = from === 0 ? 0 : source.indexOf("\n", from) + 1;
  const end = source.lastIndexOf("\n", from + EXCERPT_CHARS);
  return source.slice(start, end > start ? end : from + EXCERPT_CHARS);
}

/** The thread's messages before `text`, as a follow-up needs them. */
export function earlierMessages(t: CommentThread, text: string): string {
  const last = t.messages.findLastIndex((m) => m.author === "user" && withoutClaudeTag(m.text) === text);
  return t.messages
    .slice(0, Math.max(0, last))
    .map((m) => `${m.author === "claude" ? "Claude" : "User"}: ${withoutClaudeTag(m.text)}`)
    .join("\n");
}

/** What Claude is asked about a comment; `where` names its place, `source` is the file's text. */
export function sideQuestion(t: CommentThread, text: string, where: string, source: string | null): string {
  const shown = source === null ? "" : excerpt(t, source);
  const fence = shown.includes("```") ? "````" : "```";
  const earlier = earlierMessages(t, text);
  const quote = quoteOf(t);
  return [
    `The user left a comment on ${where}. Your answer is shown in the comment's thread.`,
    quote && `The comment is on:\n${quote}`,
    shown && `The file${shown === source ? "" : " around it"}, as it is now:\n${fence}\n${shown}\n${fence}`,
    earlier && `Earlier in the thread:\n${earlier}`,
    `The comment:\n${text}`,
    `If it only asks something you can answer from this conversation and the text above, answer in a line or two. ` +
      `If it asks for a change, or needs files read, commands run, or a decision from the user, don't answer it: ` +
      `reply with ${FOR_CHAT} and then one short sentence saying what will be done. It then goes to the main ` +
      `conversation by itself, so don't tell the user to ask there.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Whether a comment plainly asks for a change, so it goes to the chat's queue without asking aside first. */
export function plainlyForChat(_text: string): boolean {
  // TODO(human): recognise such comments. Until then each one is asked aside first.
  return false;
}

/** A side answer: the text for the thread, and whether the comment goes on to the chat. */
export function readSideAnswer(answer: string): { text: string; forChat: boolean } {
  const text = answer.trim();
  return text.toLowerCase().startsWith(FOR_CHAT)
    ? { text: text.slice(FOR_CHAT.length).trim(), forChat: true }
    : { text, forChat: false };
}
