/** What a sentence refers to. Apart from the reader of Markdown, which the standalone Settings window must not load. */

export type Span =
  | { type: "text" | "code" | "mention" | "task"; text: string }
  /** One message of a task's conversation. */
  | { type: "message"; text: string; task: number; id: string }
  /** A file, a tool, an option, a commit: named without marks. `full` is what was written, when `text` is shorter. */
  | { type: "name"; text: string; full?: string }
  /** Looks like a member's name, or like a Jira ticket's key. */
  | { type: "person" | "ticket"; text: string }
  | { type: "link"; href: string; text: string }
  /** Attached where it was written; `href` when the text has its address. */
  | { type: "file"; text: string; href?: string }
  | { type: "bold" | "em" | "strike"; spans: Span[] };

/** A standard is written like a ticket's key: "UTF-8", "SHA-256". */
export const KEY = "(?!(?:UTF|ISO|SHA|MD|RFC|CVE|AES|RSA|HTTP|GPT)-)[A-Z][A-Z0-9]+";
/** What before a number makes it another tracker's. */
export const ELSEWHERE = /\b(?:PR|pull request|merge request|issue|GitHub|GitLab) $/i;
/**
 * People, tickets, tasks and messages named in a sentence; not a key inside a branch or a path. A login can be an
 * e-mail address: "@jdoe@example.org".
 */
const REFS = new RegExp(
  String.raw`(^|[^\w/.#@-])(?:@(\w(?:[\w.:+-]*\w)?(?:@\w[\w-]*(?:\.\w[\w-]*)+)?)|(${KEY}-\d+)(?!\w|-\w))|(^|[^\w#&-])#(\d+)(?:/message-([A-Za-z0-9-]+))?(?!\w)`,
  "g",
);

/** Splits `text` at what `pattern` finds; `read` answers undefined to leave a match as text. */
export function split(
  text: string,
  pattern: RegExp,
  read: (m: RegExpMatchArray) => [lead: number, span: Span, length: number] | undefined,
  rest: (text: string) => Span[],
): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    const found = read(m);
    if (!found) continue;
    const [lead, span, length] = found;
    const from = m.index + lead;
    if (from > at) out.push(...rest(text.slice(at, from)));
    out.push(span);
    at = from + length;
  }
  if (at < text.length) out.push(...rest(text.slice(at)));
  return out;
}

/** Only what a sentence refers to; every other word stays as it was written. */
export const refsOf = (text: string): Span[] =>
  split(
    text,
    REFS,
    (m) => {
      const [all, before, login, key, front, task, id] = m;
      const lead = (before ?? front ?? "").length;
      const length = all.length - lead;
      if (login !== undefined) return [lead, { type: "mention", text: login }, length];
      if (key !== undefined) return [lead, { type: "ticket", text: key }, length];
      if (id !== undefined) return [lead, { type: "message", text: all.slice(lead), task: Number(task), id }, length];
      if (ELSEWHERE.test(text.slice(0, (m.index ?? 0) + lead))) return undefined;
      return [lead, { type: "task", text: task! }, length];
    },
    (t) => [{ type: "text", text: t }],
  );
