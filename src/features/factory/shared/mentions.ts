import { tx } from "@/platform/i18n";
import type { Member, Role } from "@/platform/ipc";

/** What a message says besides its words: who it asks, which tasks it names, and its code. */
export type Piece =
  | { type: "text" | "bold" | "code" | "mention" | "task"; text: string }
  /** One message of a task's conversation; `text` as written. */
  | { type: "message"; text: string; task: number; id: string }
  /** Lines of a fenced block, or lines quoted from somewhere else. */
  | { type: "block" | "quote"; text: string };

/** Code, bold, a mention or a task number; everything between them is plain text. A login can be an e-mail address. */
const INLINE =
  /`([^`\n]+)`|\*\*([^*\n]+)\*\*|(^|[\s([{,;:])@([\w.+-]*\w@\w[\w-]*(?:\.\w[\w-]*)+|[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*)|(^|[\s([{,;:])#(\d+)(?:\/message-([A-Za-z0-9-]+))?\b/g;

/** What somebody of the team is there for, beside their name. */
export const DOES: Record<Role, string> = {
  lead: "plans and decides",
  builder: "builds one task at a time",
  committer: "sorts and writes the commits",
  tester: "runs the checks",
  reviewer: "keeps the code simple",
  designer: "draws the screens",
  architect: "reads hard problems",
  specialist: "knows one subject",
};

/** The words that lead to one message wherever messages are shown: `linkTo(42, "a1")` is `#42/message-a1`. */
export const linkTo = (task: number, message: string) => `#${task}/message-${message}`;

function inline(text: string, out: Piece[]) {
  let at = 0;
  const plain = (to: number) => {
    if (to > at) out.push({ type: "text", text: text.slice(at, to) });
  };
  for (const m of text.matchAll(INLINE)) {
    const lead = (m[3] ?? m[5] ?? "").length;
    plain(m.index + lead);
    if (m[1] !== undefined) out.push({ type: "code", text: m[1] });
    else if (m[2] !== undefined) out.push({ type: "bold", text: m[2] });
    else if (m[4] !== undefined) out.push({ type: "mention", text: m[4] });
    else if (m[7] !== undefined)
      out.push({ type: "message", text: linkTo(Number(m[6]), m[7]), task: Number(m[6]), id: m[7] });
    else out.push({ type: "task", text: m[6]! });
    at = m.index + m[0].length;
  }
  plain(text.length);
}

/** The message in pieces. A mention in code or in quoted text stays text: it asks nobody. */
export function piecesOf(text: string): Piece[] {
  const out: Piece[] = [];
  let plain: string[] = [];
  const flush = () => {
    if (plain.length) inline(plain.join("\n"), out);
    plain = [];
  };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (fence) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !lines[i]!.trimStart().startsWith(fence)) body.push(lines[i]!);
      out.push({ type: "block", text: body.join("\n") });
    } else if (/^\s*>/.test(line)) {
      flush();
      const body = [line.replace(/^\s*> ?/, "")];
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1]!)) body.push(lines[++i]!.replace(/^\s*> ?/, ""));
      out.push({ type: "quote", text: body.join("\n") });
    } else plain.push(line);
  }
  flush();
  return out;
}

/** Who the message asks, as written, each once. */
export const mentionsOf = (text: string): string[] => [
  ...new Set(piecesOf(text).flatMap((p) => (p.type === "mention" ? [p.text] : []))),
];

/** A member's name as the person reads it: "Builder 2" by its role, a specialist's own name as it is. */
export function memberWord(label: string): string {
  const [, role, number = ""] =
    /^(Lead|Builder|Tester|Designer|Architect|Reviewer|Committer|Specialist)( \d+)?$/.exec(label) ?? [];
  return role ? tx(role) + number : label;
}

/**
 * How a member is called where everybody speaks for themself: "Builder" while there is one, else
 * "Builder 2". In the person's language.
 */
export function calledIn(name: string, members: readonly Member[]): string {
  const member = members.find((m) => m.name === name);
  if (!member) return memberWord(name.replace(/-/g, " "));
  const alone = !members.some((m) => m !== member && m.role === member.role && m.state !== "gone");
  return memberWord(alone ? member.label.replace(/ \d+$/, "") : member.label);
}
