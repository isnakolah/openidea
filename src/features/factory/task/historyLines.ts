/**
 * The history of a task or a ticket in one list: its record, Jira, Git and the pull request each know a part of it.
 * Nothing is guessed: what nobody wrote down has no line, and whoever is not known is not named.
 */
import { createElement, type ReactNode } from "react";
import { t, tx } from "@/platform/i18n";
import type { JiraActivity, JiraIssue, LeadChange, TaskDetail, TaskState, TicketMove } from "@/platform/ipc";
import { jiraStage } from "@/platform/jiraStatus";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, type IconName, type StatusKind } from "@/ui";
import { worded } from "../shared/hostWords";
import { taskName, withNames } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { kindOf } from "../shared/TaskStatus";
import { stateWord } from "../shared/ui";
import { inOneVoice } from "../shared/voice";
import { changing } from "./brief/model";
import { briefOf, type WithBrief } from "./brief/types";
import { filesIn, leftOutIn } from "./commit/sheet";
import { knownTicket } from "./jira";
import { YOU } from "./jiraHistory";
import { keyOf, type PageOf } from "./pageOf";
import type { InParts } from "./parts/types";
import { ROLE_WORDS, roleOf } from "./standing";
import { openTaskSubView } from "./taskViews";
import { jiraTime } from "./ticketModel";

export type HistoryKind = "status" | "jira" | "pullRequest" | "code" | "decision";

/** What became of one thing. A state has its mark on both sides, and only what it is now has the colour. */
export interface Change {
  what: string;
  from: string | null;
  to: string;
  /** The mark of `from`, and of `to`, where they are states. */
  was?: StatusKind;
  mark?: StatusKind;
  /** What is said behind it. */
  after?: string;
}

/** One of the things a line counts. */
export interface HistoryPart {
  id: string;
  atMs: number;
  text: string;
  detail?: string;
  /** Who made it, where not all of them are of one person. */
  who?: string;
  open?: () => void;
}

export interface HistoryLine {
  id: string;
  atMs: number;
  kind: HistoryKind;
  /** In the person's language; "" when nobody knows. It has a place of its own: the text never says it. */
  who: string;
  /** Each of them, where `who` names several. */
  by?: readonly string[];
  icon: ReactNode;
  /** Words with `**names**` and `` `code` ``. */
  text: string;
  /** Less of it, for where there is little room and the rest stands beside it. */
  brief?: string;
  /** The same in its parts, where it is a change of one thing. */
  change?: Change;
  /** What it counts, for whoever wants to see each. */
  parts?: readonly HistoryPart[];
  /** What else is known, for a tooltip. */
  detail?: string;
  open?: () => void;
  /** The factory's own words as its record keeps them, in English and with the names of its members. */
  recorded?: boolean;
}

/** `rank` orders what happened at the same moment, the cause first. */
export type Ranked = HistoryLine & { rank: number };

/** Two sources tell of one move at about the same time. */
const SAME_MOVE_MS = 2 * 60_000;
const near = (a: number, b: number) => Math.abs(a - b) <= SAME_MOVE_MS;
const LONGEST_ANSWER = 80;

export const icon = (name: IconName) => createElement(Icon, { name, size: 14 });

export const code = (text: string) => `\`${text}\``;

type Said = Pick<HistoryLine, "text" | "change" | "detail">;

/** "Priority Medium → High". What was not set before has no beginning to tell. */
export function changed(
  what: string,
  from: string | null,
  to: string | null,
  { was, mark, after }: Pick<Change, "was" | "mark" | "after"> = {},
): Said {
  const now = to || tx("None");
  const moved = from ? `${what} ${from} → ${now}` : `${what} ${now}`;
  return {
    text: after ? `${moved} ${after}` : moved,
    change: {
      what,
      from: from || null,
      to: now,
      ...(from && was && { was }),
      ...(mark && { mark }),
      ...(after && { after }),
    },
  };
}

/** The mark of a Jira status. Its history has names alone: the ticket knows the category of those near it. */
function markOf(status: string, issue: JiraIssue | null | undefined): StatusKind {
  const near = [issue?.status, ...(issue?.transitions.map((t) => t.to) ?? [])];
  return jiraStage({ name: status, category: near.find((s) => same(s?.name ?? null, status))?.category });
}

const listed = (names: string | null) => (names ?? "").split(/,\s*/).filter(Boolean);

/** Jira writes every sprint a ticket was ever in, before and after: only what differs happened. */
function sprintMove(from: string | null, to: string | null): Said | null {
  const [before, after] = [listed(from), listed(to)];
  const comma = t("factory.comma");
  const added = after.filter((s) => !before.includes(s)).join(comma);
  const gone = before.filter((s) => !after.includes(s));
  const left = gone.join(comma);
  // It went from sprint to sprint; where it is now is what counts.
  if (added && gone.length > 1) return { text: tx`Carried over to **${added}**`, detail: tx`Before: ${left}` };
  if (added && left) return { text: tx`Moved from **${left}** to **${added}**` };
  if (added) return { text: tx`Added to **${added}**` };
  return left ? { text: tx`Taken out of **${left}**` } : null;
}

function versionMove(from: string | null, to: string | null): Said | null {
  if (from && to) return changed(tx("Fix version"), from, to);
  if (to) return { text: tx`Fix version **${to}** set` };
  return from ? { text: tx`Fix version **${from}** taken off` } : null;
}

export const nameOf = (who: string | null) => (who === YOU ? tx(YOU) : (who ?? ""));

function priorityIcon(priority: string | null): IconName {
  if (/high|major|critical|blocker|urgent/i.test(priority ?? "")) return "arrow-up";
  return /low|minor|trivial/i.test(priority ?? "") ? "arrow-down" : "minus";
}

/** Everything Jira tells but its comments, which have their own place, and its moves, which the record knows too. */
function toldByJira(
  { kind, from, to, text }: JiraActivity,
  parent: string | null,
): [said: Said, icon: IconName] | null {
  switch (kind) {
    case "created":
      return [{ text: parent ? tx`Ticket created from the brief of **${parent}**` : tx("Ticket created") }, "ticket"];
    case "priority":
      return [changed(tx("Priority"), from, to), priorityIcon(to)];
    case "assignee":
      return [
        { text: !to ? tx("Assigned to nobody") : to === YOU ? tx("Assigned to **you**") : tx`Assigned to **${to}**` },
        "api-person",
      ];
    case "sprint": {
      const moved = sprintMove(from, to);
      return moved && [moved, "ticket-sprint"];
    }
    case "fixVersion": {
      const moved = versionMove(from, to);
      return moved && [moved, "tag"];
    }
    case "description":
      return [{ text: tx("Description changed") }, "edit"];
    case "criteria":
      return [{ text: tx("Acceptance criteria changed") }, "edit"];
    case "attachment": {
      const file = to ?? from ?? text;
      if (!file) return null;
      return [{ text: to || !from ? tx`Attached **${file}**` : tx`Removed the file **${file}**` }, "paperclip"];
    }
    case "link": {
      const other = to ?? from;
      if (!other) return text ? [{ text }, "code-link"] : null;
      return [{ text: to ? tx`Linked to **${other}**` : tx`No longer linked to **${other}**` }, "code-link"];
    }
    default:
      return null;
  }
}

/** `parent`: the task whose brief made this ticket. */
function jiraLines(events: readonly JiraActivity[], parent: string | null): Ranked[] {
  return events.flatMap((e, i): Ranked[] => {
    const atMs = jiraTime(e.at);
    const told = toldByJira(e, parent);
    if (atMs === null || !told) return [];
    return [
      {
        id: `jira:${e.kind}:${atMs}:${e.to ?? e.from ?? i}`,
        atMs,
        kind: "jira",
        who: nameOf(e.author),
        icon: icon(told[1]),
        ...told[0],
        ...(e.kind === "link" && e.text && { detail: e.text }),
        open: () => void openExternalUrl(e.url),
        rank: 3,
      },
    ];
  });
}

const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** The moves the record has: a host from before it kept them wrote its own as changes. */
function recorded(detail: TaskDetail | null): TicketMove[] {
  if (!detail) return [];
  const kept = detail.ticketMoves ?? [];
  const older = detail.changes.flatMap((c): TicketMove[] =>
    c.ticket && !kept.some((m) => same(m.to, c.ticket!.to) && near(m.atMs, c.atMs))
      ? [{ from: c.ticket.from, to: c.ticket.to, by: "lead", who: null, atMs: c.atMs }]
      : [],
  );
  return [...kept, ...older].sort((a, b) => a.atMs - b.atMs);
}

interface Told {
  event: JiraActivity;
  atMs: number;
}

/** Each move of the ticket once, whether the record, Jira or both know of it. */
function ticketLines(
  detail: TaskDetail | null,
  events: readonly JiraActivity[],
  issue: JiraIssue | null | undefined,
): Ranked[] {
  // Beside the team's board, whose moves are the task's status, Jira's are named after it.
  const what = detail ? "Jira" : tx("Status");
  const left: Told[] = events.flatMap((event) => {
    const atMs = event.kind === "status" ? jiraTime(event.at) : null;
    return atMs === null ? [] : [{ event, atMs }];
  });
  const take = (found: Told | undefined) => {
    if (found) left.splice(left.indexOf(found), 1);
    return found;
  };
  const moves = recorded(detail);
  const close = moves.map((m) =>
    take(
      left
        .filter((e) => same(e.event.to, m.to) && near(e.atMs, m.atMs))
        .sort((a, b) => Math.abs(a.atMs - m.atMs) - Math.abs(b.atMs - m.atMs))[0],
    ),
  );
  const lines = moves.map((m, i): Ranked => {
    // One made elsewhere is noticed only later: Jira knows when it was.
    const before = moves[i - 1]?.atMs ?? 0;
    const told =
      close[i] ??
      (m.by === "outside"
        ? take(
            left
              .filter((e) => same(e.event.to, m.to) && e.atMs > before && e.atMs < m.atMs)
              .sort((a, b) => b.atMs - a.atMs)[0],
          )
        : undefined);
    const from = m.from ?? told?.event.from ?? null;
    return {
      id: `ticket:${m.atMs}:${m.to}`,
      atMs: m.by === "outside" && told ? told.atMs : m.atMs,
      kind: "jira",
      who: m.by === "you" ? tx(YOU) : m.by === "lead" ? tx("Lead") : nameOf(m.who ?? told?.event.author ?? null),
      icon: icon("ticket"),
      ...changed(what, from, m.to, {
        ...(from && { was: markOf(from, issue) }),
        mark: markOf(m.to, issue),
        ...(m.by === "you" && { after: tx("from here") }),
      }),
      ...(told && { open: () => void openExternalUrl(told.event.url) }),
      rank: 3,
    };
  });
  const others = left.map(({ event: e, atMs }): Ranked => ({
    id: `jira:status:${atMs}:${e.to}`,
    atMs,
    kind: "jira",
    who: nameOf(e.author),
    icon: icon("ticket"),
    ...changed(what, e.from, e.to, {
      ...(e.from && { was: markOf(e.from, issue) }),
      ...(e.to && { mark: markOf(e.to, issue) }),
    }),
    open: () => void openExternalUrl(e.url),
    rank: 3,
  }));
  return [...lines, ...others];
}

/** "Linked CRT-733 (named in its title)": the ticket itself, not work that belongs to it. */
const LINKED = /^Linked ([A-Z][A-Z0-9]*-\d+)\b(?! to )/;

function linkedLines(changes: readonly LeadChange[]): Ranked[] {
  return changes.flatMap((c): Ranked[] => {
    const key = LINKED.exec(c.what)?.[1];
    if (!key) return [];
    // The reason stands in brackets, in the person's language once the sentence is.
    const reason = /[(（]([^()（）]+)[)）]\s*$/.exec(worded(c.what))?.[1];
    const linked = c.asked
      ? tx`Linked **${key}**`
      : reason
        ? tx`Linked **${key}** by itself: ${reason}`
        : tx`Linked **${key}** by itself`;
    return [
      {
        id: `linked:${c.id}`,
        atMs: c.atMs,
        kind: "code",
        who: tx("Lead"),
        icon: icon("code-link"),
        text: c.undone ? tx`${linked}, taken back since` : linked,
        ...(c.why && { detail: withNames(worded(c.why)) }),
        rank: 0,
      },
    ];
  });
}

/** When try `round` went back to the Builder: that is when the next round was asked for. */
const returnedAt = (detail: TaskDetail, round: number): number | null =>
  detail.rounds.find((r) => r.number > round)?.askedMs ?? null;

function sentBackLines(detail: TaskDetail): Ranked[] {
  const returned = detail.candidates.filter((c) => c.state === "returned");
  return returned.flatMap((c, i): Ranked[] => {
    const again = detail.moves?.find((m) => m.state === "building" && m.atMs > c.atMs);
    const atMs = returnedAt(detail, c.round) ?? again?.atMs;
    if (atMs == null) return [];
    return [
      {
        id: `back:${c.letter}`,
        atMs,
        kind: "code",
        who: "",
        icon: icon("undo"),
        text: t("factory.history.sentBack", { count: i + 1 }),
        ...(c.note && { detail: withNames(inOneVoice(c.note)) }),
        open: () => void openTaskSubView(detail.card.id, "checks"),
        rank: 5,
      },
    ];
  });
}

/** Where the task went on the board. Waiting for the person is no place of its own. */
function statusLines(detail: TaskDetail, back: readonly Ranked[]): Ranked[] {
  const lines: Ranked[] = [];
  let before: TaskState | null = null;
  for (const { state, atMs } of detail.moves ?? []) {
    if (state === "needsYou" || state === before) continue;
    const from = before;
    before = state;
    // Everything begins planned, and what was sent back says so itself.
    if (from === null && state === "planned") continue;
    if (state === "building" && back.some((b) => near(b.atMs, atMs))) continue;
    const { landing } = detail;
    const version = state === "done" && landing && near(landing.atMs, atMs) ? landing.version : null;
    const made = state === "testing" && detail.candidates.find((c) => near(c.atMs, atMs));
    const role = made ? roleOf(made.by, detail, { members: [] }) : null;
    lines.push({
      id: `status:${atMs}:${state}`,
      atMs,
      kind: "status",
      who: role === null ? "" : tx(role === "person" ? YOU : ROLE_WORDS[role]),
      icon: icon("arrow-right"),
      ...changed(tx("Status"), from && tx(stateWord(from)), tx(stateWord(state)), {
        ...(from && { was: kindOf(from) }),
        mark: kindOf(state),
        ...(version !== null && { after: tx`version ${version}` }),
      }),
      rank: state === "building" ? 1 : 8,
    });
  }
  return lines;
}

function workspaceLine({ workspaceMs, workspace }: TaskDetail): Ranked[] {
  if (workspaceMs == null) return [];
  const folder = workspace.path?.split(/[\\/]/).findLast(Boolean);
  const branch = workspace.branch && code(workspace.branch);
  const text =
    folder && branch
      ? tx`Worktree **${folder}** created on ${branch}`
      : branch
        ? tx`Worktree created on ${branch}`
        : tx("Worktree created");
  return [{ id: "worktree", atMs: workspaceMs, kind: "code", who: tx("Lead"), icon: icon("branch"), text, rank: 2 }];
}

function commitLine({ sheet, card }: TaskDetail): Ranked[] {
  if (!sheet?.commits.length) return [];
  const commits = t("factory.history.commits", { count: sheet.commits.length });
  const files = t("factory.details.files", { count: filesIn(sheet) });
  // What still waits for the person is not left out yet.
  const out = leftOutIn(sheet);
  const made = tx`${commits}, ${files}`;
  return [
    {
      id: "commits",
      atMs: sheet.atMs,
      kind: "code",
      who: tx("Committer"),
      icon: icon("role-committer"),
      text: out ? tx`${made}. ${out} left out` : sheet.left.length ? made : tx`${made}. Nothing left out`,
      detail: sheet.commits.map((c) => c.subject).join("\n"),
      open: () => void openTaskSubView(card.id, "changes"),
      rank: 4,
    },
  ];
}

export type RequestStep =
  | "opened"
  | "draft"
  | "approved"
  | "approvedWithNotes"
  | "changesAsked"
  | "rejected"
  | "voteTakenBack"
  | "merged"
  | "abandoned"
  | "closed";

const STEP: Record<RequestStep, [word: string, mark: StatusKind]> = {
  opened: ["Opened", "review"],
  draft: ["Opened as a draft", "progress"],
  approved: ["Approved", "done"],
  approvedWithNotes: ["Approved with suggestions", "done"],
  changesAsked: ["Changes asked for", "failed"],
  rejected: ["Rejected", "failed"],
  voteTakenBack: ["Vote taken back", "review"],
  merged: ["Merged", "done"],
  abandoned: ["Abandoned", "neutral"],
  // GitHub has no other word for one that was given up.
  closed: ["Closed", "neutral"],
};

/** "Pull request 8768 Approved", with the mark of what it is now. */
export function requestIs(id: number | string, step: RequestStep, into?: string): Said {
  const [word, mark] = STEP[step];
  return changed(tx`Pull request ${id}`, null, tx(word), {
    mark,
    ...(into && { after: tx`into ${code(into)}` }),
  });
}

function pullRequestLines({ card, landing, moves }: TaskDetail): Ranked[] {
  const pr = card.pullRequest;
  const doneMs = landing?.atMs ?? moves?.findLast((m) => m.state === "done")?.atMs;
  const merged = (said: Said): Ranked[] =>
    doneMs === undefined
      ? []
      : [{ id: "merged", atMs: doneMs, kind: "pullRequest", who: "", icon: icon("git-merge"), ...said, rank: 7 }];
  if (!pr) return landing ? merged({ text: tx`Merged into ${code(landing.branch)}` }) : [];
  const open = pr.url ? { open: () => void openExternalUrl(pr.url!) } : {};
  const opened: Ranked = {
    id: "opened",
    atMs: pr.openedMs,
    kind: "pullRequest",
    // The factory opens it for a try of the team's.
    who: pr.candidate ? tx("Lead") : "",
    icon: icon("toolwindow-pull-requests"),
    ...requestIs(pr.id, "opened"),
    detail: pr.title,
    ...open,
    rank: 6,
  };
  return [
    ...(pr.openedMs > 0 ? [opened] : []),
    ...(pr.state === "merged" ? merged(requestIs(pr.id, "merged", pr.target)).map((l) => ({ ...l, ...open })) : []),
  ];
}

/** Who placed the task, and into how many it was divided. */
function briefLines(detail: TaskDetail & WithBrief): Ranked[] {
  const brief = briefOf(detail);
  if (!brief) return [];
  const parts = changing(brief);
  const [first] = parts;
  const line = { id: "brief", kind: "decision" as const, rank: 9 };
  if (brief.approvedMs !== null) {
    const count = parts.length;
    return [
      {
        ...line,
        atMs: brief.approvedMs,
        who: tx(YOU),
        icon: createElement(RoleFace, { role: "person", size: 14 }),
        text:
          count > 1
            ? tx`Approved the brief: **${count} sub-tasks**`
            : first
              ? tx`Approved the brief: **${first.name}**`
              : tx("Approved the brief"),
        ...(count > 1 && { detail: parts.map((p) => [p.name, p.title].filter(Boolean).join(": ")).join("\n") }),
      },
    ];
  }
  if (brief.state !== "started" || !first) return [];
  return [
    {
      ...line,
      atMs: brief.atMs,
      who: tx(ROLE_WORDS.architect),
      icon: createElement(RoleFace, { role: "architect", size: 14 }),
      text: tx`Placed in **${first.name}** by itself`,
      ...(brief.why && { detail: withNames(worded(brief.why)) }),
    },
  ];
}

/** `isBriefTold`: the brief has a line of its own, which says what came of it. */
function decisionLines({ decisions }: TaskDetail, isBriefTold: boolean): Ranked[] {
  return decisions.flatMap((d): Ranked[] => {
    if (isBriefTold && (d.kind as string) === "brief") return [];
    if (d.state !== "answered" || d.answeredMs === null || !d.answer) return [];
    const said = (d.options.find((o) => o.id === d.answer)?.label ?? d.answer).trim().split("\n")[0]!;
    const answer = withNames(
      worded(said.length > LONGEST_ANSWER ? `${said.slice(0, LONGEST_ANSWER).trimEnd()}…` : said),
    );
    // Approved and refused with its own buttons, not with an answer of the question.
    const at = d.kind === "firstWork" ? d.repository : null;
    const agreed = !/^(?:refuse|not?\b)/i.test(d.answer);
    return [
      {
        id: `decision:${d.id}`,
        atMs: d.answeredMs,
        kind: "decision",
        who: tx(YOU),
        icon: createElement(RoleFace, { role: "person", size: 14 }),
        text: at
          ? agreed
            ? tx`Let the team work in **${at}**`
            : tx`Not in **${at}**`
          : tx`Answered **${answer}**`,
        detail: withNames(inOneVoice(d.question)),
        rank: 9,
      },
    ];
  });
}

/**
 * Newest first. `jira` is what `useJiraHistory` read of the page's ticket; `work` is what is known of the work on
 * it from Git, the host of the repository and the conversations.
 */
export function historyLines(page: PageOf, jira: readonly JiraActivity[], work: readonly Ranked[] = []): HistoryLine[] {
  const detail = page.kind === "ticket" ? null : page.detail;
  const issue = page.kind === "ticket" ? page.dossier?.issue : undefined;
  const key = keyOf(page);
  const known = issue ?? (key ? knownTicket(key) : null);
  const partOf = (detail?.card as InParts | undefined)?.partOf ?? null;
  const lines = [...jiraLines(jira, partOf === null ? null : taskName(partOf)), ...ticketLines(detail, jira, known), ...work];
  // The ticket says when it was made, and not who made it: its reporter can be somebody else.
  const createdMs = jira.some((e) => e.kind === "created") ? null : jiraTime(issue?.created);
  if (createdMs !== null)
    lines.push({
      id: "created",
      atMs: createdMs,
      kind: "jira",
      who: "",
      icon: icon("ticket"),
      text: tx("Ticket created"),
      rank: 0,
    });
  if (detail) {
    const back = sentBackLines(detail);
    const brief = briefLines(detail);
    lines.push(
      ...linkedLines(detail.changes),
      ...workspaceLine(detail),
      ...commitLine(detail),
      ...back,
      ...statusLines(detail, back),
      ...pullRequestLines(detail),
      ...brief,
      ...decisionLines(detail, brief.length > 0),
    );
  }
  return lines.sort((a, b) => b.atMs - a.atMs || b.rank - a.rank).map(({ rank: _, ...line }) => line);
}
