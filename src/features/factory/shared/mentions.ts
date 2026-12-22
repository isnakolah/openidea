/** What a message says besides its words: who it asks, which tasks it names, and its code. */
import type { Member, Role, TaskCard } from "@/platform/ipc";

export type Piece =
  | { type: "text" | "bold" | "code" | "mention" | "task"; text: string }
  /** One message of a task's conversation; `text` as written. */
  | { type: "message"; text: string; task: number; id: string }
  /** Lines of a fenced block, or lines quoted from somewhere else. */
  | { type: "block" | "quote"; text: string };

/** Code, bold, a mention or a task number; everything between them is plain text. */
const INLINE =
  /`([^`\n]+)`|\*\*([^*\n]+)\*\*|(^|[\s([{,;:])@([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*)|(^|[\s([{,;:])#(\d+)(?:\/message-([A-Za-z0-9-]+))?\b/g;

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

const ROLE_NAMES: readonly { role: Role; name: string }[] = [
  { role: "lead", name: "Lead" },
  { role: "builder", name: "Builder" },
  { role: "tester", name: "Tester" },
  { role: "designer", name: "Designer" },
  { role: "architect", name: "Architect" },
  { role: "reviewer", name: "Reviewer" },
];

/** The mentions nobody on the team answers to. */
export function unknownMentions(text: string, members: readonly Member[]): string[] {
  const known = new Set([...ROLE_NAMES.map((r) => r.name), ...members.map((m) => m.name)].map((n) => n.toLowerCase()));
  return mentionsOf(text).filter((name) => !known.has(name.toLowerCase()));
}

export interface Completion {
  /** What replaces the typed text, with its `@` or `#`. */
  insert: string;
  label: string;
  detail: string;
  member?: Member;
}

/** The `@` or `#` word that ends at `caret`, while it is being typed. */
export function completionAt(text: string, caret: number): { from: number; sign: "@" | "#"; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(?:^|[\s([{,;:])([@#])([A-Za-z0-9-]*)$/.exec(before);
  if (!m) return null;
  const from = caret - m[2]!.length - 1;
  // Inside a fenced block it is code.
  if ((before.match(/^\s*```/gm)?.length ?? 0) % 2) return null;
  return { from, sign: m[1] as "@" | "#", query: m[2]! };
}

const LIMIT = 8;

/**
 * People first, then the roles that reach one eligible person. A role with one person is that
 * person, so it is not offered twice.
 */
export function complete(
  at: { sign: "@" | "#"; query: string },
  members: readonly Member[],
  cards: readonly Pick<TaskCard, "id" | "title">[],
  anyOf: (role: string) => string,
): Completion[] {
  const query = at.query.toLowerCase();
  if (at.sign === "#")
    return cards
      .filter((c) => String(c.id).startsWith(query) || (query !== "" && c.title.toLowerCase().includes(query)))
      .slice(0, LIMIT)
      .map((c) => ({ insert: `#${c.id}`, label: `#${c.id}`, detail: c.title }));
  const here = members.filter((m) => m.state !== "gone");
  const people = here.map((m) => ({
    insert: `@${m.name}`,
    label: `@${m.name}`,
    detail: m.task === null ? m.responsibility : `#${m.task}${m.activity ? ` · ${m.activity}` : ""}`,
    member: m,
  }));
  const roles = ROLE_NAMES.filter(
    (r) => here.some((m) => m.role === r.role) && !here.some((m) => m.name.toLowerCase() === r.name.toLowerCase()),
  ).map((r) => ({ insert: `@${r.name}`, label: `@${r.name}`, detail: anyOf(r.name) }));
  const matches = (c: Completion) => c.label.slice(1).toLowerCase().replace("-", "").includes(query.replace("-", ""));
  return [...people, ...roles].filter(matches).slice(0, LIMIT);
}
