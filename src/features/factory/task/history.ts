/** The trace of a task: who did what, when, and what it left behind. */
import { tx } from "@/platform/i18n";
import type { Member, Message, Proof, TaskDetail } from "@/platform/ipc";
import { isEvent } from "../shared/Message";
import { mentionsOf, piecesOf } from "../shared/mentions";
import { personLabel } from "../shared/ui";

export interface TraceEntry {
  id: string;
  atMs: number;
  /** Member name, "You" or "Factory". */
  who: string;
  text: string;
  candidate: string | null;
  proof: Proof[];
  /** Tasks it names. */
  links: number[];
  access: string | null;
}

const LONG = 90;

/** The first sentence, without the people it is addressed to. */
function gist(text: string): string {
  const plain = piecesOf(text)
    .flatMap((p) =>
      p.type === "mention" || p.type === "block" || p.type === "quote"
        ? []
        : [p.type === "task" ? `#${p.text}` : p.type === "message" ? `#${p.task}` : p.text],
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const first = /^.*?[.?!](?=\s|$)/.exec(plain)?.[0] ?? plain;
  const short = first.length > LONG ? `${first.slice(0, LONG).trimEnd()}…` : first;
  return short.replace(/\.$/, "");
}

function wording(m: Message, label: (name: string) => string): string {
  if (isEvent(m)) return gist(m.text);
  const who = m.author === "You" ? tx("You") : label(m.author);
  if (m.kind === "handoff" && m.candidate) return tx`${who} handed over candidate ${m.candidate}`;
  const [to] = mentionsOf(m.text);
  if (to && m.kind !== "result") return tx`${who} asked ${label(to)}: ${gist(m.text)}`;
  return tx`${who}: ${gist(m.text)}`;
}

/** Talk that asked nobody and left nothing behind is only in the conversation. */
const leftSomething = (m: Message) =>
  m.kind !== "text" ||
  m.author === "You" ||
  m.author === "Factory" ||
  m.proof.length > 0 ||
  m.links.length > 0 ||
  m.grant !== null ||
  mentionsOf(m.text).length > 0;

export function traceOf(detail: TaskDetail): TraceEntry[] {
  const label = (name: string) =>
    personLabel(
      name,
      detail.people.find((m: Member) => m.name === name),
    );
  return detail.messages
    .filter(leftSomething)
    .map((m) => ({
      id: m.id,
      atMs: m.atMs,
      who: m.author,
      text: wording(m, label),
      candidate: m.candidate,
      proof: m.proof,
      links: m.links,
      access: detail.grants.find((g) => g.id === m.grant)?.target ?? null,
    }))
    .sort((a, b) => a.atMs - b.atMs);
}
