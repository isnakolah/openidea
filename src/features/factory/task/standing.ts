/** What the page of a task says: where it is, what keeps it, and what was done for each check. */
import { tx } from "@/platform/i18n";
import type {
  Decision,
  FactorySnapshot,
  MergeConflict,
  Proof,
  Role,
  Silence,
  TaskCheck,
  TaskDetail,
  TaskHold,
  TaskState,
} from "@/platform/ipc";
import { proofName } from "../shared/proof-name";
import { checkState, currentCandidate } from "./places";

const ROLES: readonly Role[] = ["lead", "builder", "tester", "designer", "architect", "reviewer", "specialist"];

/** The role behind a name of the record; one who left the team is known by the name alone. */
export function roleOf(name: string, detail: TaskDetail, factory: Pick<FactorySnapshot, "members">): Role | "person" {
  if (name === "You") return "person";
  const member = [...detail.people, ...factory.members].find((m) => m.name === name);
  return member?.role ?? ROLES.find((r) => name.toLowerCase().startsWith(r)) ?? "lead";
}

export const ROLE_WORDS: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
};

/** Where the task is; one that waits for the person is where it stopped. */
export function stageOf(detail: TaskDetail): Exclude<TaskState, "needsYou"> {
  const { state, pullRequest } = detail.card;
  if (state !== "needsYou") return state;
  if (pullRequest?.state === "open" && !detail.conflict) return "review";
  const built = detail.candidates.at(-1);
  if (built && built.state !== "returned" && detail.checks.some((c) => checkState(c, built.letter) !== "notRun"))
    return "testing";
  return detail.rounds.length || built ? "building" : "planned";
}

export type Trouble =
  | { kind: "offline"; host: string }
  | { kind: "merge"; conflict: MergeConflict }
  | { kind: "silent"; silence: Silence; role: Role }
  | { kind: "held"; hold: TaskHold };

/** Holds that end only when somebody does something. */
const HELD = new Set<TaskHold["reason"]>(["blocked", "failedRestarts", "missingRunner", "setAside"]);

/** What keeps the task from going on by itself, the most urgent of it. */
export function troubleOf(detail: TaskDetail, factory: Pick<FactorySnapshot, "host" | "members">): Trouble | null {
  const { conflict, silence, card } = detail;
  if (!factory.host.connected) return { kind: "offline", host: factory.host.name };
  if (conflict) return { kind: "merge", conflict };
  if (card.hold && HELD.has(card.hold.reason)) return { kind: "held", hold: card.hold };
  if (silence) {
    const role = roleOf(silence.member, detail, factory);
    return { kind: "silent", silence, role: role === "person" ? "lead" : role };
  }
  return null;
}

/** Nobody works on it although somebody should. */
export const isStuck = (trouble: Trouble | null): boolean =>
  trouble?.kind === "silent" ||
  (trouble?.kind === "held" && (trouble.hold.reason === "blocked" || trouble.hold.reason === "failedRestarts"));

/** One thing an agent did for a check. */
export interface Did {
  key: string;
  role: Role | "person";
  text: string;
  atMs: number | null;
  /** What it opens: the changes of a try, the check itself, or what was recorded. */
  opens: { candidate: string } | { check: string } | { proof: Proof } | null;
}

/** What was done for `check`, oldest first; the last is how it went. */
export function didFor(check: TaskCheck, detail: TaskDetail, factory: Pick<FactorySnapshot, "members">): Did[] {
  if (check.candidate === null || check.state === "notRun") return [];
  const made = detail.candidates.find((c) => c.letter === check.candidate);
  const result = detail.messages.findLast(
    (m) => m.kind === "result" && m.candidate === check.candidate && m.author !== "Factory",
  );
  const tester = result ? roleOf(result.author, detail, factory) : "tester";
  const atMs = result?.atMs ?? null;
  const out: Did[] = [];
  if (made)
    out.push({
      key: "built",
      role: roleOf(made.by, detail, factory),
      text: tx`Built in try ${made.letter}`,
      atMs: made.atMs,
      opens: { candidate: made.letter },
    });
  if (check.test || check.untested)
    out.push({
      key: "test",
      role: "builder",
      text: check.test ? tx`Its test: ${check.test}` : tx`No test: ${check.untested!}`,
      atMs: null,
      opens: null,
    });
  for (const proof of check.proof.filter((p) => p.available))
    out.push({ key: proof.digest, role: tester, text: proofName(proof), atMs: null, opens: { proof } });
  const how = {
    passed: tx("Tested, it passes"),
    failed: check.note ?? tx("Failed. Sent back to the Builder"),
    running: tx("Trying it now"),
    noRunner: check.note ?? tx("It can't be tried here"),
  }[check.state];
  out.push({ key: "result", role: tester, text: how, atMs, opens: { check: check.id } });
  return out;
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
