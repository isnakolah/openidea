/** What the person and the Lead said to each other. What is said on a task stands in its activity. */
import type { Decision, Member, Message, PassedOn } from "@/platform/ipc";
import { lead } from "../board/model";
import { answerWord } from "../shared/decide";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";

export type Said =
  | { kind: "you" | "them"; id: string; atMs: number; message: Message }
  | { kind: "answered"; id: string; question: string; answer: string };

/**
 * Whether `m` was said to the person. Records from before the Lead spoke for everyone have answers of
 * the whole team, and what the Lead said about the work without naming anybody.
 */
function isTold(
  m: Message,
  leadName: string | undefined,
  byId: ReadonlyMap<string, Message>,
  answers: ReadonlySet<string>,
): boolean {
  if (m.kind === "told") return true;
  if (m.author === "Factory" || (m.kind !== "text" && m.kind !== "handoff")) return false;
  if (answers.has(m.id)) return true;
  if (m.replyTo !== null && byId.get(m.replyTo)?.author === "You") return true;
  // What it answers the factory is about the running of the work.
  if (m.replyTo !== null && byId.get(m.replyTo)?.author === "Factory") return false;
  return m.task === null && m.author === leadName && !m.text.startsWith("@") && m.deliveries.length === 0;
}

const answerOf = (d: Decision): string => answerWord(d.options.find((o) => o.id === d.answer)?.label ?? "Answered");

/** The conversation in `messages`. A question that waits stands over the message box, not here. */
export function talkOf(
  messages: readonly Message[],
  decisions: readonly Decision[],
  members: readonly Member[],
): Said[] {
  const leadName = lead({ members: [...members] })?.name;
  const byId = new Map(messages.map((m) => [m.id, m]));
  const answers = new Set(
    messages.flatMap((m) => (m.author === "You" ? m.deliveries.flatMap((d) => d.answer ?? []) : [])),
  );
  const asked = new Map(decisions.map((d) => [d.id, d]));
  /** Settled in words of one's own: those words are the answer. */
  const words = new Map(
    messages.flatMap((m): [string, string][] => (m.decision && m.author === "You" ? [[m.decision, m.text]] : [])),
  );
  const out: Said[] = [];
  const met = new Set<string>();
  for (const m of messages) {
    const { id, atMs } = m;
    if (m.decision) {
      const d = asked.get(m.decision);
      if (!d || d.state !== "answered" || d.task !== null || met.has(d.id)) continue;
      met.add(d.id);
      out.push({
        kind: "answered",
        id: `answer:${id}`,
        question: withNames(worded(d.question)),
        answer: words.get(d.id) ?? answerOf(d),
      });
    } else if (m.author === "You") {
      if (m.kind === "text" || m.kind === "handoff" || m.kind === "round")
        out.push({ kind: "you", id, atMs, message: m });
    } else if (isTold(m, leadName, byId, answers) && (m.task === null || m.replyTo === null))
      out.push({ kind: "them", id, atMs, message: m });
  }
  return out;
}

/**
 * What was handed to a task out of each message, under the Lead's answer to it, or under the message
 * itself until there is one.
 */
export function passedBy(said: readonly Said[]): ReadonlyMap<string, readonly PassedOn[]> {
  const out = new Map<string, readonly PassedOn[]>();
  for (const l of said) {
    if (l.kind !== "you" || !l.message.passed?.length) continue;
    const answer = said.findLast((a) => a.kind === "them" && a.message.replyTo === l.id);
    const at = answer?.id ?? l.id;
    out.set(at, [...(out.get(at) ?? []), ...l.message.passed]);
  }
  return out;
}

/** The Lead still has an answer to give. */
export const awaited = (said: readonly Said[]): boolean =>
  said.some(
    (l) => l.kind === "you" && l.message.deliveries.some((d) => d.state === "queued" || d.state === "pickedUp"),
  );
