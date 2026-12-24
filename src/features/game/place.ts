/** What the Game tab shows of a task, worked out from the factory's record. */
import type {
  Candidate,
  FactorySnapshot,
  GameInfo,
  Member,
  Message,
  Proof,
  Round,
  TaskCheck,
  TaskDetail,
} from "@/platform/ipc";
import type { Clip, ClipCheck } from "./clip";
import type { PlaceState, View } from "./source";

/** What a task is called: by the key of its Jira issue, else by its number. */
export function nameOfTask(task: number, { detail, factory }: Pick<PlaceState, "detail" | "factory">): string {
  const cards = [...(detail ? [detail.card] : []), ...(factory?.cards ?? []), ...(factory?.setAside ?? [])];
  const card = cards.find((c) => c.id === task);
  const external = card?.external;
  return card?.ticket ?? (external?.provider.toLowerCase() === "jira" ? external.label : `#${task}`);
}

/** "CRT-733 Refuse orders after closing"; a title that starts with the name is enough. */
export function titleOfTask(detail: TaskDetail): string {
  const { card } = detail;
  const name = nameOfTask(card.id, { detail, factory: null });
  return card.title.startsWith(name) ? card.title : `${name} ${card.title}`;
}

export interface CandidateClip {
  candidate: Candidate;
  proof: Proof;
}

/** The newest recording of every candidate, oldest candidate first. */
export function clipsOf(detail: TaskDetail): CandidateClip[] {
  return detail.candidates.flatMap((candidate) => {
    const { letter } = candidate;
    const recordings = [
      ...detail.messages.filter((m) => m.candidate === letter).flatMap((m) => m.proof),
      ...detail.checks.filter((c) => c.candidate === letter).flatMap((c) => c.proof),
    ].filter((p) => p.kind === "recording" && p.available);
    const proof = recordings.at(-1);
    return proof ? [{ candidate, proof }] : [];
  });
}

export const current = (detail: TaskDetail): Candidate | undefined =>
  detail.candidates.find((c) => c.letter === detail.card.candidate) ?? detail.candidates.at(-1);

/** The version a candidate became. */
export function versionOf(detail: TaskDetail, factory: FactorySnapshot | null, candidate: Candidate): number | null {
  if (detail.landing?.candidate === candidate.letter) return detail.landing.version;
  return factory?.versions.find((v) => v.task === detail.card.id && v.commit === candidate.commit)?.number ?? null;
}

/** The last two candidates that have clips, when the later one answers comments of a new round. */
export function pairOf(detail: TaskDetail): { before: CandidateClip; after: CandidateClip } | null {
  const clips = clipsOf(detail);
  const after = clips.at(-1);
  if (!after) return null;
  const before = clips.findLast((c) => c.candidate.round < after.candidate.round);
  return before ? { before, after } : null;
}

export function viewsOf(detail: TaskDetail | null, factory: FactorySnapshot | null): View[] {
  if (!detail) return ["play"];
  return [
    "play",
    ...(clipsOf(detail).length ? (["clip"] as const) : []),
    ...(pairOf(detail) ? (["round"] as const) : []),
    ...(factory?.versions.length ? (["versions"] as const) : []),
  ];
}

/** The view that answers why the person came. */
export function viewOf(detail: TaskDetail | null, factory: FactorySnapshot | null, chosen: View | null): View {
  const views = viewsOf(detail, factory);
  if (chosen && views.includes(chosen)) return chosen;
  if (!detail) return "play";
  const { state } = detail.card;
  const wanted: View =
    state === "needsYou"
      ? "round"
      : state === "done"
        ? factory?.versions.some((v) => v.current && v.task === detail.card.id && v.restores !== null)
          ? "versions"
          : "clip"
        : state === "building" && detail.card.returns > 0
          ? "clip"
          : "play";
  return views.includes(wanted) ? wanted : views.includes("clip") && wanted === "round" ? "clip" : "play";
}

/** Which clip to start with: the one that sent the task back explains it best, until the next round begins. */
export const firstClip = (clips: readonly CandidateClip[], round = 0): CandidateClip | undefined =>
  clips.findLast((c) => c.candidate.state === "returned" && c.candidate.round >= round) ?? clips.at(-1);

export interface CheckLine {
  text: string;
  state: TaskCheck["state"];
  note: string | null;
}

/** What is known of the checks on a candidate: the factory's results on it, else its clip's. */
export function checksOn(detail: TaskDetail, candidate: Candidate, clip: Clip | null | undefined): CheckLine[] {
  const known = detail.checks.filter((c) => c.candidate === candidate.letter);
  if (known.length)
    return detail.checks.map((c) => ({
      text: c.text,
      state: c.candidate === candidate.letter ? c.state : "notRun",
      note: c.note,
    }));
  return (clip?.checks ?? []).map((c: ClipCheck) => ({ text: c.check, state: c.outcome, note: c.note || null }));
}

export const passedOf = (lines: readonly CheckLine[]) => lines.filter((l) => l.state === "passed").length;

const memberOf = (detail: TaskDetail, role: string): Member | undefined => {
  const all = detail.people.filter((m) => m.role === role && m.state !== "gone");
  return all.find((m) => m.task === detail.card.id) ?? all.find((m) => detail.card.people.includes(m.name));
};
export const testerOf = (detail: TaskDetail): Member | undefined => memberOf(detail, "tester");

/** Whose game shows the task as it is now: its Builder's while it is built, then its Tester's. */
export const playerOf = (detail: TaskDetail): Member | undefined => {
  const { state } = detail.card;
  return state === "building" ? memberOf(detail, "builder") : state === "testing" ? testerOf(detail) : undefined;
};

export interface Watched {
  game: number;
  /** Who plays it. */
  who: string;
  /** The play test that plays it, in their name. */
  test: string | null;
}

/** The teammate's game to watch: the one of the task's player, or without a task the newest there is. */
export function watchedOf(
  games: readonly GameInfo[],
  detail: TaskDetail | null,
  factory: FactorySnapshot | null,
): Watched | null {
  const theirs = games.filter((g) => g.owner !== "" && !g.inTab);
  if (detail) {
    const player = playerOf(detail);
    const game = player?.session ? theirs.findLast((g) => g.owner === player.session) : undefined;
    return player && game ? { game: game.id, who: player.label, test: game.test } : null;
  }
  const game = theirs.at(-1);
  if (!game) return null;
  const who = factory?.members.find((m) => m.session === game.owner)?.label ?? game.by;
  return { game: game.id, who, test: game.test };
}

export const lastRound = (detail: TaskDetail): Round | undefined => detail.rounds.at(-1);

export interface Step {
  atMs: number;
  who: string;
  what: "pinned" | "handed" | "tested";
  text: string;
}

/** How a round went: what was asked, who handed over, who played it. */
export function stepsOf(detail: TaskDetail, round: Round): Step[] {
  return detail.messages
    .filter((m) => m.round === round.number)
    .flatMap((m: Message): Step[] => {
      const step = { atMs: m.atMs, who: m.author };
      if (m.pin) return [{ ...step, what: "pinned", text: m.text }];
      if (m.kind === "handoff" && m.candidate) return [{ ...step, what: "handed", text: m.candidate }];
      return m.kind === "result" ? [{ ...step, what: "tested", text: m.text }] : [];
    })
    .filter((s, i, all) => s.what !== "pinned" || all.findIndex((o) => o.what === "pinned") === i);
}
