/**
 * The lines that say where a task or a ticket stands: those the Lead wrote, or, while it wrote none for how things
 * are now, the same said from the record. Pure; there is always at least one, unless the page itself asks what the
 * task waits for.
 */
import { t, tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, JiraIssue, OverviewLine, TaskCard, TaskDetail } from "@/platform/ipc";
import { worded, wordedAll } from "../shared/hostWords";
import { closedOnWord } from "../shared/onWord";
import { isUnplaced } from "../shared/repository";
import type { WithRepositories } from "../shared/repositoryTypes";
import { isBrief, shownAs } from "./brief/model";
import { canMove, firstWorkOf, isFirstWork, preparingLines } from "./firstWork/model";
import { failedStep, flowsOf } from "./flows";
import type { PageOf } from "./pageOf";
import { isParent } from "./parts/model";
import { currentCandidate } from "./places";
import { stageOf, troubleOf, worksOf } from "./standing";
import { columnOf } from "./ticketModel";

/** What of the factory the lines depend on. */
type Known = Pick<FactorySnapshot, "decisions" | "host" | "members" | "projectId"> & WithRepositories;

/** What the person can do about a line, at its end. */
export type LineGo = { answer: string } | { choose: "repository" } | { flow: { path: string; step: number } };

export interface ShownLine extends OverviewLine {
  go?: LineGo;
}

/** The questions about the task that wait for the person, oldest first. */
function askedOf(detail: TaskDetail, all: readonly Decision[]): Decision[] {
  const known = new Map([...detail.decisions, ...all].map((d) => [d.id, d]));
  return [...known.values()]
    .filter((d) => d.task === detail.card.id && d.state === "waiting")
    .sort((a, b) => a.askedMs - b.askedMs);
}

/** The step where a flow of the task failed. */
function failedFlow(detail: TaskDetail): { path: string; step: number } | null {
  for (const flow of flowsOf(detail)) {
    const step = failedStep(flow.steps);
    if (step !== null) return { path: flow.file, step };
  }
  return null;
}

function ticketLine(card: TaskCard | null, issue: JiraIssue | null): OverviewLine {
  const mirror = card?.mirror;
  if (!card) return { mark: "waits", text: tx("It is not on the board, so the team does not touch it.") };
  if (!mirror) return { mark: "waits", text: wordedAll(tx("The team works on it."), card.line) };
  if (mirror.gone) return { mark: "none", text: tx("No longer yours in Jira.") };
  if (mirror.kind === "following") {
    const owner = issue ? issue.assignee?.displayName : mirror.assignee;
    return {
      mark: "waits",
      text: owner
        ? tx`${owner} works on it. You watch it, and the team does not touch it.`
        : tx("Nobody works on it yet. You watch it, and the team does not touch it."),
    };
  }
  const stands = columnOf(issue?.status ?? { name: mirror.status, category: mirror.category });
  if (stands === "done")
    return {
      mark: "passed",
      text: tx("Yours in Jira, and done there. The team leaves it alone until you hand it over."),
    };
  return {
    mark: "waits",
    text:
      stands === "planned"
        ? tx("Yours in Jira, not started. The team leaves it alone until you hand it over.")
        : tx("Yours in Jira, in progress. The team leaves it alone until you hand it over."),
  };
}

/** What passes, said once for all of it. */
function passing(detail: TaskDetail): OverviewLine[] {
  const works = worksOf(detail);
  const count = works.filter((w) => w.state === "passed").length;
  if (!count) return [];
  const text =
    count === works.length ? t("factory.overview.allPass", { count }) : t("factory.overview.passing", { count });
  return [{ mark: "passed", text }];
}

/** What does not hold yet, and that the Builder has it again. */
function failing(detail: TaskDetail): OverviewLine[] {
  const failed = worksOf(detail).filter((w) => w.state === "failed");
  const made = currentCandidate(detail);
  const back = made?.state === "returned";
  const [first] = failed;
  if (!first)
    return back ? [{ mark: "failed", text: wordedAll(made?.note, tx("The Tester sent it back to the Builder.")) }] : [];
  const count = failed.length;
  const criterion = first.check.text;
  return [
    {
      mark: "failed",
      text: wordedAll(
        count === 1 ? tx`“${criterion}” does not hold yet.` : t("factory.overview.failing", { count }),
        back ? tx("The Tester sent it back to the Builder.") : null,
      ),
    },
  ];
}

/** When a story is done: its designs are what is to be reached. */
function toBeDrawn({ card, story }: TaskDetail): string | null {
  const count = story?.designs.length ?? 0;
  if (count === 0) return null;
  if (isParent(card)) return tx("Nothing built yet. Each sub-task is done when its designs look as drawn.");
  if (count === 1) return tx("Nothing built yet. It is done when the design looks as drawn.");
  return count === 2
    ? tx("Nothing built yet. It is done when both designs look as drawn.")
    : tx`Nothing built yet. It is done when all ${count} designs look as drawn.`;
}

function plannedLine(detail: TaskDetail): OverviewLine {
  const drawn = toBeDrawn(detail);
  if (drawn) return { mark: "waits", text: drawn };
  const count = detail.checks.length;
  return {
    mark: "waits",
    text: count ? t("factory.overview.planned", { count }) : tx("Nothing built yet. It starts when a Builder is free."),
  };
}

function buildingLine({ card, goal, steps }: TaskDetail): OverviewLine {
  const step = steps?.findLast((s) => s.endedMs === null)?.text;
  // Without a step the card repeats what is to be reached, which stands above this line.
  const repeats = card.state !== "building" || goal.startsWith(card.line.replace(/[.…]+$/, ""));
  const own = step ?? (repeats ? "" : card.line);
  return { mark: "waits", text: own ? worded(own) : tx("The Builder is working on it.") };
}

function testingLines(detail: TaskDetail): OverviewLine[] {
  const { card } = detail;
  const failed = failing(detail);
  if (failed.length) return [...passing(detail), ...failed];
  if (currentCandidate(detail)?.state === "passed") {
    const own = card.state === "testing" ? card.line : "";
    return [{ mark: "passed", text: own ? worded(own) : tx("Everything passed.") }];
  }
  return [...passing(detail), { mark: "waits", text: tx("Being tried out.") }];
}

function reviewLines(detail: TaskDetail): OverviewLine[] {
  const { card } = detail;
  const request = card.pullRequest?.id;
  // A card that needs the person says the question in its line, not how the review goes.
  const text =
    card.state === "review" && card.line
      ? wordedAll(tx("It is in review."), card.line)
      : request === undefined
        ? tx("It is in review.")
        : tx`It is in review as pull request ${request}.`;
  return [...passing(detail), { mark: "waits", text }];
}

function doneLines(detail: TaskDetail, issue: JiraIssue | null): OverviewLine[] {
  const { card, landing } = detail;
  // Nothing proves what was closed on somebody's word.
  if (closedOnWord(card)) return [{ mark: "none", text: card.line ? worded(card.line) : tx("Marked done by you.") }];
  const version = landing?.version ?? card.version;
  if (version === null) return [{ mark: "passed", text: card.line ? worded(card.line) : tx("It is done.") }];
  const inJira = issue?.status ? tx`${issue.key} is in ${issue.status.name} in Jira.` : null;
  return [...passing(detail), { mark: "passed", text: wordedAll(tx`Merged as version ${version}.`, inJira) }];
}

const STOPPED = new Set(["blocked", "failedRestarts", "missingRunner"]);

/** Where the work is, without what waits for the person. `held`: the strip over the page says what holds it. */
function stageLines(detail: TaskDetail, issue: JiraIssue | null, asks: boolean, held: boolean): OverviewLine[] {
  const { card, sheet } = detail;
  if (card.own)
    return card.own.asksReview
      ? [{ mark: "you", text: worded(card.line) || tx("It waits for your review.") }]
      : [
          {
            mark: "waits",
            text: wordedAll(
              card.line && `${worded(card.line)}.`,
              tx("The team leaves it alone until you hand it over."),
            ),
          },
        ];
  if (card.review) return [{ mark: "waits", text: worded(card.line) || tx("It is in review.") }];
  if (card.state === "done") return doneLines(detail, issue);
  if (card.hold && !(asks && card.hold.reason === "decision")) {
    const { reason, text } = card.hold;
    const nothing = card.state === "planned" && !detail.candidates.length ? tx("Nothing built yet.") : null;
    // The strip says why it stopped. Here is only what there is of it.
    if (held) return nothing ? [{ mark: "waits", text: nothing }] : [...passing(detail), ...failing(detail)];
    return [{ mark: STOPPED.has(reason) ? "failed" : "waits", text: wordedAll(nothing, text) || tx("It waits.") }];
  }
  if (sheet?.state === "sorting") {
    const count = sheet.sorting.length;
    return [
      ...passing(detail),
      {
        mark: "waits",
        text: count
          ? t("factory.overview.sorting", { count })
          : tx("The Committer sorts the changed files into commits."),
      },
    ];
  }
  if (sheet?.state === "heldBack")
    return [{ mark: "failed", text: sheet.note ? worded(sheet.note) : tx("Its commits are held back.") }];
  switch (stageOf(detail)) {
    case "planned":
      return asks ? [] : [plannedLine(detail)];
    case "building": {
      const failed = failing(detail);
      return asks ? failed : [...failed, buildingLine(detail)];
    }
    case "testing":
      return testingLines(detail);
    case "review":
      return reviewLines(detail);
    case "done":
      return doneLines(detail, issue);
  }
}

const lastWith = (lines: readonly ShownLine[], mark: OverviewLine["mark"]) =>
  lines.findLastIndex((l) => l.mark === mark);

/**
 * What the Lead wrote, while it still fits. An answer of the person's makes it old, as it does for the host; until the
 * wording they asked for is there, only what no longer waits for them goes.
 */
function writtenOf(
  { overview, card, decisions }: TaskDetail,
  asked: number,
  all: readonly Decision[],
): readonly OverviewLine[] {
  if (!overview) return [];
  const isSettled = (d: Decision) => d.task === card.id && d.answeredMs !== null && d.answeredMs > overview.atMs;
  if (![...decisions, ...all].some(isSettled)) return overview.lines;
  if (!overview.pending) return [];
  let left = asked;
  return overview.lines.filter((l) => l.mark !== "you" || left-- > 0);
}

/** What the overview of `page` says. `issue`: its Jira ticket, when that was read. */
export function overviewLines(page: PageOf, factory: Known | null, issue: JiraIssue | null): ShownLine[] {
  if (page.kind === "ticket") return [ticketLine(page.card, page.dossier?.issue ?? issue)];
  const { detail } = page;
  // The first work in a repository has its own place on the page, with everything it asks.
  const first = firstWorkOf(detail, factory);
  // So has a brief while it is written or waits, and the question whether the work belongs elsewhere.
  const brief = shownAs(detail);
  const briefed = brief === "asks" || brief === "failed" || brief === "reading";
  const hasPlace = (d: Decision) =>
    (first && isFirstWork(d)) || (briefed && isBrief(d)) || (d.kind as string) === "wrongRepository";
  const asked = askedOf(detail, factory?.decisions ?? []).filter((d) => !hasPlace(d));
  // The strip has room for one thing: with the factory out of reach or a merge to make, it does not say the hold.
  const held = !!factory && troubleOf(detail, factory)?.kind === "held";
  const written = writtenOf(detail, asked.length, factory?.decisions ?? []);
  // Newer than anything the Lead wrote.
  const preparing = factory && preparingLines(detail.card, factory);
  const base =
    first || briefed
      ? written.filter((l) => l.mark !== "you")
      : preparing
        ? preparing
        : written.length
          ? written
          : stageLines(detail, issue, asked.length > 0, held);
  const lines: ShownLine[] = base.map((l) => ({ ...l }));

  const [question] = asked;
  if (question) {
    const go = { answer: question.id };
    const count = asked.length;
    const said = lines.filter((l) => l.mark === "you").length;
    const words = worded(question.question);
    if (said >= count) lines[lastWith(lines, "you")]!.go = go;
    else if (count === 1) lines.push({ mark: "you", text: tx`It waits for you: ${words}`, go });
    else lines.push({ mark: "you", text: t("factory.overview.questions", { count }), go });
  }

  const flow = failedFlow(detail);
  const failed = lastWith(lines, "failed");
  if (flow && failed >= 0) lines[failed]!.go = { flow };

  // It belongs in no repository until the person has said which.
  if (isUnplaced(detail.card) && canMove(detail) && !briefed) {
    const at = lines.findLast((l) => !l.go);
    if (at) Object.assign(at, { mark: "you", go: { choose: "repository" } });
  }

  return lines.length || first || briefed ? lines : [{ mark: "waits", text: tx("It waits.") }];
}

/** One thing said about the overview. */
export interface Said {
  id: string;
  /** Who, by the name the record has. */
  by: string;
  text: string;
  atMs: number;
  /** The Lead has the message before it and has not answered yet. */
  writing?: boolean;
}

/** So many of the last messages about the overview stand under it; the others are in the activity. */
const TALK_SHOWN = 4;

/** What stands under the overview, and nowhere else on the page. */
export const shownTalk = (detail: TaskDetail): Said[] => talkOf(detail).slice(-TALK_SHOWN);

/** What the person asked about the overview, each followed by its answer. */
export function talkOf(detail: TaskDetail): Said[] {
  const ids = new Set(detail.overview?.asked);
  const asked = detail.messages.filter((m) => m.author === "You" && (ids.has(m.id) || m.about?.place === "overview"));
  const answerOf = (m: (typeof asked)[number]) => m.deliveries.findLast((d) => d.answer)?.answer ?? null;
  return asked.flatMap((m, i): Said[] => {
    const mine = { id: m.id, by: m.author, text: m.text, atMs: m.atMs };
    const id = answerOf(m);
    const answer = id === null ? undefined : detail.messages.find((a) => a.id === id);
    if (answer) {
      // One answer to several messages stands under the last of them.
      if (asked.slice(i + 1).some((later) => answerOf(later) === id)) return [mine];
      return [mine, { id: answer.id, by: answer.author, text: answer.text, atMs: answer.atMs }];
    }
    const read = m.deliveries.some((d) => d.state === "queued" || d.state === "pickedUp");
    return read ? [mine, { id: `${m.id}:writing`, by: "Lead", text: "", atMs: m.atMs, writing: true }] : [mine];
  });
}
