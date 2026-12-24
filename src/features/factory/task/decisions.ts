/** What the Lead decided, or the Factory did by itself, for a task: each once, whatever told it. */
import type { LeadChange, Message, TaskDetail } from "@/platform/ipc";
import { ASIDE, BACK, MERGED, type Decided } from "../shared/decisionWords";
import type { HistoryKind, HistoryLine } from "./historyLines";

/** Two records of one moment. */
const SAME_MS = 2_000;
const isSoon = (a: { atMs: number }, b: { atMs: number }) => Math.abs(a.atMs - b.atMs) < SAME_MS;

/** The host's own sentence of a change that is said beside its record. */
const saysToo = ({ text }: Message, { what }: LeadChange) =>
  text === what || (ASIDE.test(what) && /^Set aside\b/.test(text)) || (BACK.test(what) && text === "Taken back");

interface Decisions {
  made: Decided[];
  /** Messages that say nothing else. */
  said: ReadonlySet<string>;
  /** Lines of the history that tell of the same. */
  lines: ReadonlySet<HistoryLine>;
}

/** `plan`: the project's changes, for a task that was added from this one. */
export function decisionsOf(
  { messages, changes }: Pick<TaskDetail, "messages" | "changes">,
  lines: readonly HistoryLine[],
  plan: readonly LeadChange[],
  isOf: (line: HistoryLine, change: LeadChange) => boolean,
): Decisions {
  const said = new Set<string>();
  const told = new Set<HistoryLine>();
  const elsewhere = messages.flatMap((m) =>
    m.change === null || changes.some((c) => c.id === m.change) ? [] : plan.filter((c) => c.id === m.change),
  );
  const made = [...changes, ...elsewhere].map((change): Decided => {
    const message = messages.find((m) => m.change === change.id);
    const back = change.undone
      ? messages.find((m) => m.author === "You" && m.text === `Undone: ${change.what}` && m.atMs >= change.atMs)
      : undefined;
    // What the Lead explains in words of its own stays a message.
    if (message && (message.author === "Factory" || message.text === change.what)) said.add(message.id);
    if (back) said.add(back.id);
    for (const m of messages)
      if (m.author === "Factory" && m.change === null && isSoon(m, change) && saysToo(m, change)) said.add(m.id);
    const line = lines.find((l) => isOf(l, change));
    if (line) told.add(line);
    return {
      by: message?.author === "You" ? "you" : message?.author === "Factory" ? "factory" : "lead",
      what: change.what,
      change,
      message: message && said.has(message.id) ? message.id : null,
      step: change.ticket && line ? line : null,
      undoneMs: back?.atMs ?? null,
      asked: messages.some((m) => m.author === "You" && m.text === `@Lead Please take this back: ${change.what}`),
    };
  });
  for (const m of messages) {
    if (m.author !== "Factory" || m.change !== null || said.has(m.id)) continue;
    if (m.kind !== "change" && !MERGED.test(m.text)) continue;
    said.add(m.id);
    made.push({
      by: "factory",
      what: m.text,
      change: null,
      message: m.id,
      step: null,
      undoneMs: null,
      asked: false,
    });
  }
  return { made, said, lines: told };
}

/** Where History's filter has it. */
export function kindOfDecision({ what, change }: Decided): HistoryKind {
  if (change?.ticket) return "jira";
  if (MERGED.test(what) || / pull request \d+/.test(what)) return "pullRequest";
  return /^(?:Linked|Put) /.test(what) ? "code" : "decision";
}
