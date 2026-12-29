/** What was found before the start, as cards of the board. */
import { t, tx, useI18n } from "@/platform/i18n";
import type { FoundTask, Mirror, OwnWork, ReviewCard, Setup, TaskCard, TaskState } from "@/platform/ipc";
import { day, daysAgo } from "../../shared/format";
import { isQuick } from "../../shared/workflow";
import { capital } from "../page/names";
import { teamCards } from "../store";

/** What a card says before the start that a task of the team does not. */
export interface CardMark {
  /** In place of the name it would have as a task. */
  name?: string;
  /** Its place in the plan. */
  tag?: string;
  /** About its checks, which nobody has run. */
  checks?: string;
  /** The person's branch it is on. */
  branch?: string;
  /** It has no button to hand it over or to review it. */
  kept?: boolean;
  onReview?: () => void;
}

interface PlanCard {
  card: TaskCard;
  mark: CardMark;
  found: FoundTask;
}

const numbers = new Map<string, number>();

/** The board counts its cards; before the start they have only ids. Below zero no task has the same number. */
export function numberOf(id: string): number {
  let number = numbers.get(id);
  if (number === undefined) numbers.set(id, (number = -numbers.size - 1));
  return number;
}

export const isTeams = (found: FoundTask) => found.whose === "team";
export const isOthers = (found: FoundTask) => found.whose === "other";
export const isFinished = (found: FoundTask) => found.state === "delivered" || found.state === "verified";
const asksReview = ({ whose, work }: FoundTask) => whose === "other" && !!work?.asksReview && work.pullRequest !== null;

const joined = (parts: readonly (string | null)[]) => parts.filter((p) => p !== null).join(t("factory.comma"));

/** "claude" and "Claude Code" are both called Claude. */
const agentName = (agent: string) => capital(agent.split(/[\s-]/)[0] ?? agent);

/** "today", "yesterday", "on Friday", "on 9 Dec". */
function onDay(ms: number): string {
  const ago = daysAgo(ms);
  if (ago <= 0) return tx("today");
  if (ago === 1) return tx("yesterday");
  if (ago > 6) return tx`on ${day(ms)}`;
  const { locale } = useI18n.getState();
  const weekday = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { weekday: "long" }).format(ms);
  return tx`on ${weekday}`;
}

const ago = (ms: number) => t("factory.found.daysAgo", { count: Math.max(0, daysAgo(ms)) });

/** "Your branch, 6 commits, the last one 9 days ago". */
function workLine(work: OwnWork, others: boolean): string {
  const { kind, author, agent, commits, uncommitted, threads, lastMs } = work;
  const loose = uncommitted > 0 ? t("factory.found.uncommitted", { count: uncommitted }) : null;
  if (kind === "pullRequest") {
    const whose = !others ? tx("Your pull request") : author ? tx`Pull request of ${author}` : tx("Pull request");
    const answers =
      threads === 0 ? null : threads === 1 ? tx("1 comment to answer") : tx`${threads} comments to answer`;
    return joined([whose, answers, loose]);
  }
  if (kind === "conversation") {
    const who = agent ? agentName(agent) : tx("an agent");
    return joined([lastMs === null ? tx`You and ${who}` : tx`You and ${who} ${onDay(lastMs)}`, loose]);
  }
  const whose = !others ? tx("Your branch") : author ? tx`Branch of ${author}` : tx("Somebody else's branch");
  const last = commits > 0 && lastMs !== null ? tx`the last one ${ago(lastMs)}` : null;
  return joined([whose, commits > 0 ? t("factory.found.commits", { count: commits }) : null, last, loose]);
}

/** The line under the title: why the team has it, or how far somebody is with it. */
export function lineOf(found: FoundTask): string {
  const { work, reason, status, origin, assignee } = found;
  if (isFinished(found)) return tx("Finished before the factory");
  if (isTeams(found) && reason) return reason;
  if (asksReview(found))
    return work?.author ? tx`${work.author} asks for your review` : tx("Somebody asks for your review");
  if (work) return workLine(work, isOthers(found));
  if (!isTeams(found) && status) return joined([status, assignee ?? tx("nobody has it")]);
  return origin;
}

const CATEGORIES: Partial<Record<TaskState, string>> = { planned: "new", done: "done" };
/** The category Jira gives to what is under way. */
const UNDER_WAY = "indeterminate";

function mirrorOf(found: FoundTask, key: string): Mirror {
  return {
    kind: isOthers(found) ? "following" : "assigned",
    key,
    status: found.status ?? "",
    category: CATEGORIES[found.column ?? "planned"] ?? UNDER_WAY,
    issueType: null,
    assignee: found.assignee ?? null,
    updated: null,
    pullRequests: [],
    comments: null,
    gone: false,
  };
}

const reviewOf = (work: OwnWork, pullRequest: number): ReviewCard => ({
  pullRequest,
  author: work.author ?? "",
  url: work.url ?? "",
  stage: "reading",
  drafted: 0,
  kept: 0,
  sent: 0,
  open: 0,
  replied: 0,
  vote: null,
  state: "open",
});

/** Something only a ticket or a document tells of: there is no work on it yet. */
const untouched = (label: string): OwnWork => ({
  kind: "branch",
  label,
  branch: null,
  commit: null,
  commits: 0,
  uncommitted: 0,
  lastMs: null,
  session: null,
  agent: null,
  pullRequest: null,
  url: null,
  threads: 0,
  author: null,
  asksReview: false,
});

/** A ticket shows as Jira has it when it is known whose it is; one that nobody has can simply be handed over. */
const isMirror = (found: FoundTask) => !!found.key && !(found.whose !== "other" && !found.assignee);

export function foundCard(found: FoundTask): TaskCard {
  const { key = null, work = null, drafted = [] } = found;
  const done = isFinished(found);
  const plain = isTeams(found) || done;
  const review = !plain && asksReview(found) ? reviewOf(work!, work!.pullRequest!) : null;
  const mirror = !plain && !review && key && isMirror(found) ? mirrorOf(found, key) : null;
  // The line says how many comments wait; a mark of its own would open a task that is not there.
  const own = plain || review || mirror ? null : { ...(work ?? untouched(key ?? found.title)), threads: 0 };
  return {
    id: numberOf(found.id),
    title: found.title,
    line: lineOf(found),
    state: done ? "done" : isTeams(found) ? "planned" : (found.column ?? "planned"),
    size: found.size,
    priority: found.priority,
    order: found.order ?? Number.MAX_SAFE_INTEGER,
    next: false,
    people: [],
    checksTotal: isTeams(found) ? drafted.length : 0,
    checksPassed: 0,
    checksFailed: 0,
    candidate: null,
    returns: 0,
    sinceMs: work?.lastMs ?? 0,
    costUsd: null,
    version: null,
    hold: null,
    after: [],
    model: null,
    fresh: false,
    external: null,
    revision: 0,
    ticket: mirror || review ? null : key,
    pullRequest: null,
    mirror,
    update: null,
    waitsIn: null,
    review,
    closed: null,
    own,
  };
}

const PLACES = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh"];

/** `place`: where it stands among the team's cards, from 0. */
export function markOf(found: FoundTask, place: number): CardMark {
  const { key, number, work, sources, commits, drafted = [] } = found;
  if (isFinished(found)) return key ? {} : { name: commits[0]?.slice(0, 7) ?? tx("Earlier") };
  if (isTeams(found)) {
    const at = PLACES[place];
    return {
      ...(!key && { name: number ? `#${number}` : t("factory.new") }),
      ...(at && { tag: tx(at) }),
      ...(drafted.length > 0 && { checks: t("factory.found.drafted", { count: drafted.length }) }),
    };
  }
  const kept = isOthers(found) ? { kept: true } : {};
  if (asksReview(found)) return {};
  if (key) return kept;
  if (work?.kind === "conversation" && !work.branch) return { ...kept, name: tx("Conversation") };
  if (work?.kind === "branch" && work.branch)
    return { ...kept, branch: isOthers(found) ? tx("Somebody else's branch") : tx("A branch of yours") };
  return work ? kept : { ...kept, name: sources[0]?.label ?? t("factory.new") };
}

/** How it is called in a sentence of the Lead: its ticket, or the number it gets. */
export const namesOf = ({ key, number }: FoundTask): string[] => [
  ...(key ? [key] : []),
  ...(number ? [`#${number}`] : []),
];

/**
 * Every card on the board: the team's first and in the Lead's order, then the others as they were found. Where tasks are
 * quick, the checks that were drafted are left out.
 */
export function planCards(setup: Setup): PlanCard[] {
  const team = teamCards(setup).filter((f) => !isFinished(f));
  const rest = setup.found.filter((f) => f.accepted && !team.includes(f));
  const quick = isQuick(setup.delegation);
  return [...team, ...rest].map((found, i) => {
    const shown = quick ? { ...found, drafted: [] } : found;
    return { found, card: foundCard(shown), mark: markOf(shown, i) };
  });
}
