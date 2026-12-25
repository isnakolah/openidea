/** Everyone: who needs the person, who works on what, who waits for what. */
import { tx } from "@/platform/i18n";
import type {
  Decision,
  FactorySnapshot,
  Member,
  Role,
  TaskCard,
} from "@/platform/ipc";
import { duration, now as present } from "../shared/format";
import { worded } from "../shared/hostWords";
import { plainNames } from "../shared/names";
import type { Target } from "./kind";
import { isFailed, standingOf, type Standing } from "./model";
import { did, said } from "./sentences";
import type { WorkStep } from "./types";

export interface FollowRow {
  target: Target;
  /** 1 to 9, its key; `null` beyond them and for work that has not begun. */
  number: number | null;
  member: Member;
  /** `null`: the Lead, which works on the whole board. */
  card: TaskCard | null;
  group: "needs" | "works" | "waits";
  step: WorkStep | null;
  doing: string;
  evidence: string;
  sinceMs: number;
  decision: Decision | null;
}

/** Not in the bindings yet (contract C15): a parent is worked on in its parts. */
type Parted = TaskCard & {
  parts?: { total: number } | null;
  partOf?: number | null;
};

export const hasParts = (card: TaskCard): boolean =>
  ((card as Parted).parts?.total ?? 0) > 0;
const partOf = (card: TaskCard | null): number | null =>
  (card as Parted | null)?.partOf ?? null;

const isOurs = (card: TaskCard) =>
  !card.mirror && !card.own && !hasParts(card) && card.state !== "done";
const isAt = (card: TaskCard) => (m: Member) =>
  m.task === card.id &&
  m.role !== "lead" &&
  m.state !== "gone" &&
  m.state !== "idle";

/** Whether there is a member to look at on this task. */
export const isFollowable = (
  factory: { members: readonly Member[] },
  card: TaskCard,
): boolean =>
  isOurs(card) && (card.people.length > 0 || factory.members.some(isAt(card)));

/** "+4 −1", "41 of 63", "2 commits", "1 of 3"; empty when there is none. */
export function evidenceOf(step: WorkStep): string {
  const { kind, tests, of, count } = step;
  if (kind === "commits")
    return !count ? "" : count === 1 ? tx("1 commit") : tx`${count} commits`;
  if (kind === "tests" && tests) {
    const ran = tests.passed + tests.failed;
    if (tests.total !== null) return tx`${ran} of ${tests.total}`;
    return ran === 1 ? tx("1 test") : tx`${ran} tests`;
  }
  if (of) return tx`${of.done} of ${of.all}`;
  if (kind === "criteria" && tests && tests.total !== null)
    return tx`${tests.passed + tests.failed} of ${tests.total}`;
  return [
    step.added ? `+${step.added}` : "",
    step.removed ? `\u2212${step.removed}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const QUIET_MS = 6 * 60_000;

/** "quiet for 6 min", once nothing happened for that long. A step that still runs is not silence. */
export function quietOf(
  step: WorkStep | null,
  sinceMs: number | null,
  atMs = present(),
): string {
  const last = step ? step.endedMs : sinceMs;
  return last !== null && atMs - last >= QUIET_MS
    ? tx`quiet for ${duration(atMs - last)}`
    : "";
}

const word = (role: Role) => role.charAt(0).toUpperCase() + role.slice(1);

/** For a step or a card whose member is not in the team's list. */
function somebody(role: Role, name = word(role)): Member {
  const label = name.replace(/-/g, " ");
  return {
    name,
    label,
    short: label.charAt(0) + (/\d+$/.exec(label)?.[0] ?? ""),
    role,
    state: "idle",
    model: null,
    effort: null,
    usualModel: null,
    modelReason: null,
    task: null,
    activity: null,
    sinceMs: null,
    session: null,
    worktree: null,
    branch: null,
    queued: 0,
    responsibility: "",
    tools: [],
    addedByLead: false,
    replacedBy: null,
  };
}

/** Who did a step. There is one Committer, whatever its number. */
export const memberOf = (
  factory: Pick<FactorySnapshot, "members">,
  step: Pick<WorkStep, "member" | "role">,
): Member =>
  factory.members.find((m) => m.name === step.member) ??
  (step.role === "committer"
    ? factory.members.find((m) => m.role === "committer")
    : undefined) ??
  somebody(step.role, step.member);

const ROLE_AT: Record<TaskCard["state"], Role> = {
  planned: "builder",
  building: "builder",
  testing: "tester",
  review: "reviewer",
  needsYou: "builder",
  done: "builder",
};

const newestOf = (steps: readonly WorkStep[]): WorkStep | null =>
  steps.reduce<WorkStep | null>(
    (a, b) => (a && a.startedMs > b.startedMs ? a : b),
    null,
  );

/** Who has the task now, and the step to show of them. */
function atWorkOn(
  factory: FactorySnapshot,
  card: TaskCard,
  now: readonly WorkStep[],
): [Member, WorkStep | null] {
  const step = newestOf(now.filter((s) => s.task === card.id));
  const here = factory.members.filter(isAt(card));
  if (step) {
    const by = memberOf(factory, step);
    // Between two steps the next member may have it already.
    if (step.endedMs === null || here.length === 0 || here.includes(by))
      return [by, step];
  }
  const latest = [...here].sort((a, b) => (b.sinceMs ?? 0) - (a.sinceMs ?? 0));
  const member =
    latest.find((m) => m.state === "working") ??
    latest[0] ??
    factory.members.find((m) => card.people.includes(m.name)) ??
    somebody(ROLE_AT[card.state], card.people[0]);
  return [member, null];
}

function doingOf(
  factory: FactorySnapshot,
  standing: Standing,
  card: TaskCard | null,
  member: Member,
  step: WorkStep | null,
): string {
  const host = (text: string | null | undefined) =>
    text ? plainNames(worded(text), factory) : "";
  switch (standing.is) {
    case "asks":
      return host(standing.decision.question);
    case "failed":
      return standing.trouble
        ? tx("Its model is not allowed here")
        : tx("Does not answer");
    case "waits":
      return host(standing.start?.text ?? standing.hold?.text ?? card?.line);
    case "held":
      return tx("Stopped, waits for you to hand it back");
    case "paused":
      if (step) return did(step, tx);
      break;
    default:
      if (step) return said(step, tx);
  }
  // Just seated: no step yet.
  return host(member.activity ?? card?.line);
}

const groupOf = (
  standing: Standing,
  card: TaskCard | null,
): FollowRow["group"] => {
  if (standing.is === "asks" || standing.is === "failed") return "needs";
  if (standing.is === "waits") return "waits";
  return card?.state === "needsYou" && standing.is === "live"
    ? "needs"
    : "works";
};

function rowOf(
  factory: FactorySnapshot,
  card: TaskCard | null,
  now: readonly WorkStep[],
  atMs: number,
): FollowRow {
  const [member, step]: [Member, WorkStep | null] = card
    ? atWorkOn(factory, card, now)
    : [
        factory.members.find((m) => m.role === "lead") ?? somebody("lead"),
        newestOf(now.filter((s) => s.task === null)),
      ];
  const standing = standingOf(factory, card, step ? [step] : []);
  const decision = standing.is === "asks" ? standing.decision : null;
  const since =
    decision?.askedMs ??
    (standing.is === "waits"
      ? (standing.start?.sinceMs ?? standing.hold?.sinceMs)
      : undefined) ??
    member.sinceMs ??
    card?.sinceMs ??
    step?.startedMs ??
    atMs;
  // The Lead waits for something to happen most of the time.
  const quiet =
    card && standing.is === "live" ? quietOf(step, member.sinceMs, atMs) : "";
  return {
    target: card ? { type: "task", task: card.id } : { type: "lead" },
    number: null,
    member,
    card,
    group: groupOf(standing, card),
    step,
    doing: doingOf(factory, standing, card, member, step),
    evidence:
      standing.is === "live" || standing.is === "held"
        ? quiet || (step ? evidenceOf(step) : "")
        : "",
    sinceMs: since,
    decision,
  };
}

/** Planned work that is about to start. */
const isNext = (factory: FactorySnapshot, card: TaskCard) =>
  card.state === "planned" &&
  isOurs(card) &&
  (card.next || (factory.usage.queue ?? []).some((s) => s.task === card.id));

const GROUPS: readonly FollowRow["group"][] = ["needs", "works", "waits"];

/**
 * One row for each task with a member, and one for the Lead. The newest task stands first in its group, so that a
 * step never moves a row. `now` has the newest step of each member; `partsOf` puts the parts of a task on top.
 */
export function followRows(
  factory: FactorySnapshot,
  now: readonly WorkStep[],
  { partsOf, atMs = present() }: { partsOf?: number; atMs?: number } = {},
): FollowRow[] {
  const begun = factory.cards.filter((c) => isFollowable(factory, c));
  const next = factory.cards.filter(
    (c) => !isFollowable(factory, c) && isNext(factory, c),
  );
  const first = (row: FollowRow) =>
    partsOf !== undefined && partOf(row.card) === partsOf ? 0 : 1;
  const rows = [
    ...begun.map((card) => rowOf(factory, card, now, atMs)),
    ...next.map((card): FollowRow => ({
      ...rowOf(factory, card, now, atMs),
      group: "waits",
    })),
  ].sort((a, b) => first(a) - first(b) || b.card!.id - a.card!.id);
  const lead = factory.members.find((m) => m.role === "lead");
  const isLeadBusy =
    lead && (lead.state === "working" || lead.state === "notAnswering");
  if (isLeadBusy || now.some((s) => s.task === null))
    rows.push(rowOf(factory, null, now, atMs));
  const started = new Set(begun);
  let number = 0;
  return GROUPS.flatMap((group) => rows.filter((r) => r.group === group)).map(
    (row) => {
      const counts = !row.card || started.has(row.card);
      return counts && number < 9 ? { ...row, number: ++number } : row;
    },
  );
}

export interface AwayRow {
  step: WorkStep;
  failed: boolean;
}

const AWAY_ROWS = 4;

/** The one step that tells most of a member's stretch of work: a check that still fails, else the last one. */
function tellOf(stretch: readonly WorkStep[]): AwayRow {
  const check = stretch.findLast(
    (s) => s.kind === "tests" || s.kind === "criteria" || s.kind === "build",
  );
  return check && isFailed(check)
    ? { step: check, failed: true }
    : { step: stretch.at(-1)!, failed: false };
}

/** What happened after `seen`, in at most four steps by their time. */
export function awayRows(steps: readonly WorkStep[], seen: number): AwayRow[] {
  const stretches: WorkStep[][] = [];
  for (const step of steps) {
    if (step.id <= seen) continue;
    const last = stretches.at(-1);
    if (last?.[0]?.member === step.member) last.push(step);
    else stretches.push([step]);
  }
  const told = stretches.map(tellOf);
  const wanted = [
    ...told.slice(-1),
    ...told.filter((r) => r.failed).reverse(),
    ...told,
  ];
  return [...new Set(wanted)]
    .slice(0, AWAY_ROWS)
    .sort((a, b) => a.step.id - b.step.id);
}
