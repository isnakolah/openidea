/** What the person and the Lead said to each other, out of a record that also holds the team's own talk. */
import { tx } from "@/platform/i18n";
import type { Decision, Member, Message, TaskCard } from "@/platform/ipc";
import { lead } from "../board/model";
import { inOneVoice } from "../shared/voice";

type Said =
  | { kind: "you" | "them"; id: string; text: string; atMs: number; message: Message | null }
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

const answerOf = (d: Decision): string => d.options.find((o) => o.id === d.answer)?.label ?? tx("Answered");

/**
 * The conversation about `about`: a task, or the whole work with `null`. A question that waits is
 * asked over the message box; only its reason stands here.
 */
export function talkOf(
  messages: readonly Message[],
  decisions: readonly Decision[],
  members: readonly Member[],
  about: number | null,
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
      if (!d || met.has(d.id)) continue;
      met.add(d.id);
      if (d.why && d.task === about)
        out.push({ kind: "them", id, text: inOneVoice(d.why), atMs: d.askedMs, message: null });
      if (d.state === "answered")
        out.push({
          kind: "answered",
          id: `answer:${id}`,
          question: d.question,
          answer: words.get(d.id) ?? answerOf(d),
        });
    } else if (m.author === "You") {
      if (m.kind === "text" || m.kind === "handoff" || m.kind === "round")
        out.push({ kind: "you", id, text: inOneVoice(m.text), atMs, message: m });
    } else if (isTold(m, leadName, byId, answers))
      out.push({ kind: "them", id, text: inOneVoice(m.text), atMs, message: m });
  }
  return out;
}

/** What a record without any news says about its task, so that the conversation is never empty. */
export function standing(card: TaskCard): string | null {
  if (card.state === "done")
    return card.version === null ? tx("This is done.") : tx`This is done. You have it in Version ${card.version}.`;
  if (card.state === "planned") return tx("I haven't started on this yet.");
  return null;
}

/** What is being done on `card` now, without who does it. */
export function doingNow(card: TaskCard, holder: Member | undefined): { text: string; sinceMs: number | null } | null {
  if (holder?.state !== "working" || holder.task !== card.id) return null;
  const doing = holder.activity && holder.activity !== card.title ? holder.activity : null;
  const text = doing ?? (card.state === "testing" ? tx("Trying it out") : tx("Building it"));
  return { text, sinceMs: holder.sinceMs };
}

/** Words typed while a question waits: a question of theirs goes to the Lead, all else is the answer. */
export const asksBack = (text: string): boolean => /[?？]["'”’)]*$/.test(text.trim());
