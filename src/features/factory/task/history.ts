/** The trace of a task: who did what, when, and what it left behind. */
import { tx } from "@/platform/i18n";
import type { Message, Proof, TaskDetail } from "@/platform/ipc";
import { isEvent } from "../shared/Message";
import { mentionsOf, piecesOf } from "../shared/mentions";
import { inOneVoice } from "../shared/voice";
import { commandName } from "../shared/proof-name";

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
  /** Talk on the way: asking for access, handing a request on, a move on the board. */
  minor: boolean;
}

/** What one candidate went through, or the task before there was one. */
export interface TraceGroup {
  candidate: string | null;
  /** An entry worth reading, or a run of minor ones to fold. */
  rows: (TraceEntry | TraceEntry[])[];
}

const LONG = 90;

/** The first sentence, without the people it is addressed to. */
function gist(text: string): string {
  const plain = piecesOf(inOneVoice(text))
    .flatMap((p) =>
      p.type === "mention" || p.type === "block" || p.type === "quote"
        ? []
        : [
            p.type === "task"
              ? `#${p.text}`
              : p.type === "message"
                ? `#${p.task}`
                : p.type === "code"
                  ? commandName(p.text)
                  : p.text,
          ],
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const first = /^.*?[.?!](?=\s|$)/.exec(plain)?.[0] ?? plain;
  const short = first.length > LONG ? `${first.slice(0, LONG).trimEnd()}…` : first;
  return short.replace(/\.$/, "");
}

/** `made`: this message is the one that brought what was built. The team's own names stay out of it. */
function wording(m: Message, made: boolean): string {
  if (isEvent(m)) return gist(m.text);
  if (made) return tx`Built, try ${m.candidate ?? ""}`;
  if (m.author === "You") return tx`You: ${gist(m.text)}`;
  return gist(m.text);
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

const isMinor = (m: Message) =>
  m.author !== "You" &&
  m.proof.length === 0 &&
  (m.kind === "grant" || m.kind === "change" || m.grant !== null || (m.kind === "text" && m.author !== "Factory"));

/** The trace in chapters: a candidate's begins with its handover and lasts until the next one. */
export function groupsOf(trace: readonly TraceEntry[]): TraceGroup[] {
  const groups: TraceGroup[] = [];
  for (const e of trace) {
    let group = groups.at(-1);
    if (!group || (e.candidate !== null && e.candidate !== group.candidate)) {
      group = { candidate: e.candidate, rows: [] };
      groups.push(group);
    }
    const last = group.rows.at(-1);
    if (!e.minor) group.rows.push(e);
    else if (Array.isArray(last)) last.push(e);
    else group.rows.push([e]);
  }
  // One alone takes no more room than its fold.
  for (const g of groups) g.rows = g.rows.map((r) => (Array.isArray(r) && r.length === 1 ? r[0]! : r));
  return groups;
}

export function traceOf(detail: TaskDetail): TraceEntry[] {
  // Whoever passes it on writes a handoff too.
  const brought = new Set(
    detail.candidates.map(
      (c) => detail.messages.find((m) => m.kind === "handoff" && m.candidate === c.letter && m.author === c.by)?.id,
    ),
  );
  return detail.messages
    .filter(leftSomething)
    .map((m) => ({
      id: m.id,
      atMs: m.atMs,
      who: m.author,
      text: wording(m, brought.has(m.id)),
      candidate: m.candidate,
      proof: m.proof,
      links: m.links,
      access: detail.grants.find((g) => g.id === m.grant)?.target ?? null,
      minor: isMinor(m),
    }))
    .sort((a, b) => a.atMs - b.atMs);
}
