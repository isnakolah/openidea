/** What the brief on a ticket's page says and what is still open in it. Pure. */
import type { Decision, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import type { RepositoryId, WithRepositories } from "../../shared/repositoryTypes";
import { repositoryId } from "../../shared/repository";
import { firstWorkOf } from "../firstWork/model";
import type { InParts } from "../parts/types";
import { briefOf, type Brief, type BriefQuestion, type BriefRow, type LandingWay } from "./types";

type Known = Pick<FactorySnapshot, "decisions" | "projectId"> & WithRepositories;

export const isBrief = (d: Partial<Pick<Decision, "kind">>): boolean => (d.kind as string | undefined) === "brief";

/** Nothing begins before it is settled: neither read nor owned, and the change depends on it. */
export const isOpen = (row: BriefRow): boolean =>
  row.needed && !row.without && (row.verdict === "unread" || row.verdict === "noOwner");

export const changing = ({ rows }: Pick<Brief, "rows">): BriefRow[] => rows.filter((r) => r.verdict === "changes");

/** What the person chose on this page and has not sent yet. */
export interface Chosen {
  landing: LandingWay;
  /** By the question's id; one that nobody answered and the Architect suggests nothing for is not in it. */
  answers: Record<string, string>;
}

const draftPlace = (task: number, what: string) => `brief:${task}:${what}`;
export const landingDraft = (task: number) => draftPlace(task, "landing");
export const answerDraft = (task: number, question: string) => draftPlace(task, `answer:${question}`);

/** Something of the brief was chosen on its page and not sent yet. */
export const draftsOf = (task: number, drafts: Readonly<Record<string, string>>): boolean =>
  Object.keys(drafts).some((place) => place.startsWith(draftPlace(task, "")));

const WAYS: readonly LandingWay[] = ["inOrder", "onTheirOwn", "together"];

const answerOf = (question: BriefQuestion, drafted: string | undefined): string | null => {
  if (question.options.length === 0) return (drafted ?? question.answer ?? "").trim() || null;
  const isOption = (id: string | undefined) => question.options.some((o) => o.id === id);
  return (isOption(drafted) ? drafted : (question.answer ?? question.options.find((o) => o.recommended)?.id)) ?? null;
};

/** The person's choice, else what the Architect suggests. */
export function chosenIn(brief: Brief, task: number, drafts: Readonly<Record<string, string>>): Chosen {
  const landing = WAYS.find((way) => way === drafts[landingDraft(task)]) ?? brief.landing;
  const answers = brief.questions.flatMap((q) => {
    const answer = answerOf(q, drafts[answerDraft(task, q.id)]);
    return answer === null ? [] : [[q.id, answer] as const];
  });
  return { landing, answers: Object.fromEntries(answers) };
}

/** How many things have to be settled before it can be approved. */
export const openIn = (brief: Brief, { answers }: Pick<Chosen, "answers">): number =>
  brief.rows.filter(isOpen).length + brief.questions.filter((q) => answers[q.id] === undefined).length;

export const canApprove = (brief: Brief, chosen: Pick<Chosen, "answers">): boolean =>
  brief.state === "waits" && changing(brief).length > 0 && openIn(brief, chosen) === 0;

export interface Stage {
  repositories: BriefRow[];
  /** Why it comes there, one line each. */
  why: string[];
}

/** The parts that change, together with those that can land at the same time, one stage after the other. */
export function stagesOf(brief: Pick<Brief, "rows" | "steps">): Stage[] {
  const rows = changing(brief);
  const stepOf = (id: RepositoryId) => brief.steps.find((s) => s.repository === id);
  const depth = (id: RepositoryId, seen: readonly RepositoryId[] = []): number => {
    const before = (stepOf(id)?.after ?? []).filter((a) => !seen.includes(a) && rows.some((r) => r.repository === a));
    return Math.max(-1, ...before.map((a) => depth(a, [...seen, id]))) + 1;
  };
  const stages: Stage[] = [];
  for (const row of rows) {
    const stage = (stages[depth(row.repository)] ??= { repositories: [], why: [] });
    stage.repositories.push(row);
    const text = stepOf(row.repository)?.text;
    if (text) stage.why.push(text);
  }
  return stages.filter(Boolean);
}

export type Shown =
  | "reading"
  | "failed"
  /** It waits for the person. */
  | "asks"
  /** One line: it was placed without a question, or approved. */
  | "line";

/** How the page of `detail` shows its brief; `null` where there is none. */
export function shownAs(detail: TaskDetail): Shown | null {
  const brief = briefOf(detail);
  if (!brief || detail.card.hold?.reason === "setAside") return null;
  switch (brief.state) {
    case "reading":
      return "reading";
    case "failed":
      // Chosen by hand since.
      return repositoryId(detail.card) !== "home" || detail.card.state !== "planned" ? null : "failed";
    case "waits":
      return "asks";
    default:
      return "line";
  }
}

/**
 * What can be taken back of a settled brief: where the Architect placed it, until something was handed over, or the
 * person's approval, until somebody began on a sub-task. The question about first work has a "Not in" of its own.
 */
export function undoOf(
  detail: TaskDetail,
  brief: Brief,
  factory: Known | null | undefined,
): "placed" | "approved" | null {
  const { card, candidates } = detail;
  if (card.state !== "planned" && card.state !== "building") return null;
  if (card.candidate !== null || candidates.length > 0 || firstWorkOf(detail, factory)) return null;
  if (brief.state === "started") return "placed";
  const { parts } = card as InParts;
  return brief.state === "approved" && !(parts && parts.done + parts.building > 0) ? "approved" : null;
}
