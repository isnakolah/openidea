/** What the page of a task says: how far it is, how it stands in a sentence, and what will work when it is done. */
import { tx } from "@/platform/i18n";
import type { Decision, FactoryHost, FactorySnapshot, TaskCheck, TaskDetail } from "@/platform/ipc";
import { talkOf } from "../place/talk";
import { inOneVoice } from "../shared/voice";
import { checkState, currentCandidate } from "./places";

export type WayState = "done" | "now" | "asks" | "later";
export interface WayStep {
  id: "planned" | "building" | "testing" | "review" | "done";
  state: WayState;
  /** When it was over; for the present step, since when it lasts. */
  atMs: number | null;
}

const STEPS = ["planned", "building", "testing", "done"] as const;
/** Where work lands by pull request. */
const REVIEWED = ["planned", "building", "testing", "review", "done"] as const;

/** How far the task is. What was built and came back is being built again, not further. */
export function wayOf(detail: TaskDetail): WayStep[] {
  const { card, rounds, candidates, landing } = detail;
  const steps: readonly WayStep["id"][] = card.pullRequest || card.state === "review" ? REVIEWED : STEPS;
  const built = candidates.at(-1);
  const asks = card.state === "needsYou";
  const at =
    card.state === "needsYou"
      ? built && detail.checks.some((c) => checkState(c, built.letter) !== "notRun")
        ? 2
        : 1
      : steps.indexOf(card.state);
  const over = [
    rounds[0]?.askedMs ?? null,
    built?.atMs ?? null,
    rounds.findLast((r) => r.readyMs !== null)?.readyMs ?? landing?.atMs ?? null,
    ...(steps === REVIEWED ? [landing?.atMs ?? null] : []),
    landing?.atMs ?? card.sinceMs,
  ];
  return steps.map((id, i) => {
    if (i < at || (id === "done" && i === at)) return { id, state: "done", atMs: over[i]! };
    if (i > at) return { id, state: "later", atMs: null };
    return { id, state: asks ? "asks" : "now", atMs: card.sinceMs };
  });
}

const LONG = 220;

/** The first sentences of `text` that fit. */
export function briefly(text: string): string {
  const plain = text.replace(/\s+/g, " ").trim();
  if (plain.length <= LONG) return plain;
  const some = /^(?:.*?[.?!](?=\s|$)){1,2}/.exec(plain)?.[0] ?? plain;
  return some.length <= LONG ? some : `${some.slice(0, LONG).trimEnd()}…`;
}

/** How it stands: the Lead's own newest words since the task came here, else what the record says. */
export function lineOf(
  detail: TaskDetail,
  factory: Pick<FactorySnapshot, "members">,
  decision: Decision | undefined,
  host: Pick<FactoryHost, "connected" | "name">,
): string {
  const { card, landing } = detail;
  if (!host.connected) return tx`${host.name} is not connected. This is what was here last.`;
  if (decision) return briefly(inOneVoice(decision.why ?? decision.question));
  const said = talkOf(detail.messages, detail.decisions, factory.members, card.id).findLast((l) => l.kind === "them");
  const version = landing?.version ?? card.version;
  if (card.state === "done") {
    const where = version === null ? tx("This is done.") : tx`It is in Version ${version}.`;
    return said?.kind === "them" && said.message ? `${briefly(said.text)} ${where}` : where;
  }
  if (card.hold) return inOneVoice(card.hold.text);
  if (said?.kind === "them" && said.atMs >= card.sinceMs) return briefly(said.text);
  const wrong = worksOf(detail).find((w) => w.state === "failed");
  if (wrong) return tx`Not right yet: ${wrong.check.text}. I'm on it.`;
  return card.line ? inOneVoice(card.line) : briefly(detail.goal);
}

/** The checks as they stand for what was built last, those that went wrong with why. */
export function worksOf(detail: TaskDetail): { check: TaskCheck; state: TaskCheck["state"] }[] {
  const letter = detail.landing?.candidate ?? currentCandidate(detail)?.letter;
  return detail.checks.map((check) => ({ check, state: checkState(check, letter) }));
}

/** "Today: the card is checked at the end." is one side of a choice. */
const headed = (line: string) => /^([^:#`]{2,28}): (.+)$/s.exec(line);
/** "#44: Payment recovery copy: the message…"; the title stands on the link already. */
const aboutTask = (line: string) => /^#(\d+):? (?:[A-Z][^:.]{2,60}: )?(.+)$/s.exec(line);

/** What the answers of `d` mean, and what else they touch. */
export function meaningOf(d: Decision) {
  const about = d.impact.flatMap((l) => {
    const found = aboutTask(l);
    return found ? [{ task: Number(found[1]), text: found[2]! }] : [];
  });
  const sides = d.impact.flatMap((l) => {
    const found = aboutTask(l) ? null : headed(l);
    if (!found) return [];
    const [first = "", ...more] = found[2]!.split("\n").filter((p) => p.trim());
    return [{ title: found[1]!, text: first, more }];
  });
  const rest = d.impact.filter((l) => !aboutTask(l) && !headed(l));
  return { sides, about, rest };
}
