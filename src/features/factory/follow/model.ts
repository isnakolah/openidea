/** How the followed work stands, and where the person is in its steps. */
import type {
  Decision,
  FactorySnapshot,
  Member,
  ModelTrouble,
  TaskCard,
  TaskHold,
  WaitingStart,
} from "@/platform/ipc";
import type { StepBody, WorkStep } from "./types";
import type { Target } from "./kind";

export type { Target } from "./kind";

export interface FollowState {
  /** `null`: nothing is followed. */
  target: Target | null;
  steps: readonly WorkStep[];
  total: number;
  more: boolean;
  /** For everyone: the newest step of each member. */
  now: readonly WorkStep[];
  /** At most 20, the oldest goes. */
  bodies: ReadonlyMap<number, StepBody>;
  /** The step the picture is held at; `null`: Live. */
  at: number | null;
  /** The step in the picture. In Live it is the one the pace has come to. */
  shown: number | null;
  /** The newest step the person has seen. */
  seen: number;
  /** When they last looked. */
  seenMs: number;
  /** The look above the line is open. */
  look: boolean;
  /** The steps are shown in a narrow tab. */
  list: boolean;
  /** Why nothing comes. */
  lost: "reconnecting" | (string & {}) | null;
}

export type Standing =
  | { is: "nobody" }
  | { is: "paused" }
  | { is: "asks"; decision: Decision }
  /** The model is not allowed, or the member does not answer. */
  | { is: "failed"; trouble: ModelTrouble | null }
  | { is: "waits"; start: WaitingStart | null; hold: TaskHold | null }
  /** The person stopped it. */
  | { is: "held"; member: Member }
  | { is: "done" }
  | { is: "live" };

const isBusy = (m: Member) =>
  m.state !== "idle" &&
  m.state !== "gone" &&
  (m.role === "lead" || m.task !== null);

function isNobodyAtWork(
  factory: FactorySnapshot,
  steps: readonly WorkStep[],
): boolean {
  return (
    !factory.members.some(isBusy) &&
    !factory.decisions.some((d) => d.state === "waiting" && d.task !== null) &&
    !steps.some((s) => s.endedMs === null)
  );
}

/** A model that is refused stops nobody while another one takes its place. */
function failureOf(
  factory: FactorySnapshot,
  members: readonly Member[],
): { trouble: ModelTrouble | null } | null {
  for (const member of members) {
    const trouble =
      factory.modelTrouble?.find((t) => t.role === member.role) ?? null;
    if (member.state === "notAnswering") return { trouble };
    if (trouble && trouble.instead === null && member.state !== "working")
      return { trouble };
  }
  return null;
}

/** The first that fits. Without a card it is the whole team: whether anybody works, and whether the Lead does. */
export function standingOf(
  factory: FactorySnapshot,
  card: TaskCard | null,
  steps: readonly WorkStep[],
): Standing {
  if (!card && isNobodyAtWork(factory, steps)) return { is: "nobody" };
  if (factory.paused) return { is: "paused" };
  if (!card) {
    const failed = failureOf(
      factory,
      factory.members.filter((m) => m.role === "lead"),
    );
    return failed ? { is: "failed", ...failed } : { is: "live" };
  }
  const decision = factory.decisions.find(
    (d) => d.task === card.id && d.state === "waiting",
  );
  if (decision) return { is: "asks", decision };
  const members = factory.members.filter(
    (m) => m.task === card.id && m.role !== "lead" && m.state !== "gone",
  );
  const failed = failureOf(factory, members);
  if (failed) return { is: "failed", ...failed };
  // What the person started in the task's place is not the member's.
  const start =
    (factory.usage.queue ?? []).find((s) => s.task === card.id && !s.yours) ??
    null;
  const isAside = factory.setAside.some((c) => c.id === card.id);
  if (start || card.hold || isAside)
    return { is: "waits", start, hold: card.hold };
  const held = members.find((m) => m.state === "paused");
  if (held) return { is: "held", member: held };
  return { is: card.state === "done" ? "done" : "live" };
}

/** How many starts wait before this one for the same reason. */
export function aheadOf(
  factory: Pick<FactorySnapshot, "usage">,
  start: WaitingStart,
): number {
  const queue = factory.usage.queue ?? [];
  const at = queue.indexOf(start);
  return queue
    .slice(0, Math.max(at, 0))
    .filter((s) => s.reason === start.reason).length;
}

/** The picture is held, and the work went on. */
export const isBehind = ({
  at,
  steps,
}: Pick<FollowState, "at" | "steps">): boolean =>
  at !== null && steps.some((s) => s.id > at);

/** What the person has not seen yet. */
export const newSteps = ({
  steps,
  seen,
}: Pick<FollowState, "steps" | "seen">): WorkStep[] =>
  steps.filter((s) => s.id > seen);

export const stepInView = ({
  at,
  shown,
  steps,
}: Pick<FollowState, "at" | "shown" | "steps">): WorkStep | undefined =>
  steps.find((s) => s.id === (at ?? shown));

const AWAY_MS = 10 * 60_000;
const AWAY_STEPS = 4;

/** Whether "While you were away" is worth saying. */
export const wasAway = (
  s: Pick<FollowState, "at" | "steps" | "seen" | "seenMs">,
  nowMs: number,
): boolean =>
  isBehind(s) &&
  nowMs - s.seenMs >= AWAY_MS &&
  newSteps(s).length >= AWAY_STEPS;

/**
 * Its texts are held back until the secret files of the member's folder are read; then the step is written again
 * with them. Nothing says that there is a secret in it.
 */
export const isWithheld = (s: Pick<WorkStep, "texts">): boolean =>
  s.texts === "waiting";

/** The secret files could not be read in time, so its texts were let go: they never come. */
export const isNotKept = (s: Pick<WorkStep, "texts">): boolean =>
  s.texts === "notKept";

/** Something in it was found to be a secret, and is hidden. */
export const hasSecret = (s: Pick<WorkStep, "hidden" | "texts">): boolean =>
  s.hidden && s.texts === "shown";

export const isFailed = ({
  end,
  tests,
}: Pick<WorkStep, "end" | "tests">): boolean =>
  end === "failed" || (tests?.failed ?? 0) > 0;
