/**
 * The history of a task or a ticket in one list: its record, Jira, Git and the pull request each know a part of it.
 * Nothing is guessed: what nobody wrote down has no line, and whoever is not known is not named.
 */
import { createElement, type ReactNode } from "react";
import { t, tx } from "@/platform/i18n";
import type { JiraActivity, LeadChange, TaskDetail, TaskState, TicketMove } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, type IconName } from "@/ui";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { stateWord } from "../shared/ui";
import { inOneVoice } from "../shared/voice";
import { YOU } from "./jiraHistory";
import type { PageOf } from "./pageOf";
import { ROLE_WORDS, roleOf } from "./standing";
import { openTaskSubView } from "./taskViews";
import { jiraTime } from "./ticketModel";

export type HistoryKind = "status" | "jira" | "pullRequest" | "code" | "decision";

export interface HistoryLine {
  id: string;
  atMs: number;
  kind: HistoryKind;
  /** In the person's language; "" when nobody knows. */
  who: string;
  icon: ReactNode;
  /** Words with `**names**` and `` `code` ``. */
  text: string;
  /** What else is known, for a tooltip. */
  detail?: string;
  open?: () => void;
  /** The text names who did it already. */
  named?: boolean;
}

/** `rank` orders what happened at the same moment, the cause first. */
type Ranked = HistoryLine & { rank: number };

/** Two sources tell of one move at about the same time. */
const SAME_MOVE_MS = 2 * 60_000;
const near = (a: number, b: number) => Math.abs(a - b) <= SAME_MOVE_MS;
const LONGEST_ANSWER = 80;

const icon = (name: IconName) => createElement(Icon, { name, size: 14 });

const code = (text: string) => `\`${text}\``;

/** "Priority **Medium** → **High**"; a side that is empty says so. */
function change(what: string, from: string | null, to: string | null): string {
  const none = tx("None");
  return tx`${what} **${from || none}** → **${to || none}**`;
}

function by(text: string, who: string | null): string {
  if (!who) return text;
  return who === YOU ? tx`${text}, by you` : tx`${text}, by ${who}`;
}

const nameOf = (who: string | null) => (who === YOU ? tx(YOU) : (who ?? ""));

function priorityIcon(priority: string | null): IconName {
  if (/high|major|critical|blocker|urgent/i.test(priority ?? "")) return "arrow-up";
  return /low|minor|trivial/i.test(priority ?? "") ? "arrow-down" : "minus";
}

/** Everything Jira tells but its comments, which have their own place, and its moves, which the record knows too. */
function toldByJira({ kind, author, from, to, text }: JiraActivity): [text: string, icon: IconName] | null {
  switch (kind) {
    case "created":
      if (!author) return [tx("The ticket was created"), "ticket"];
      return [author === YOU ? tx("You created the ticket") : tx`**${author}** created the ticket`, "ticket"];
    case "priority":
      return [by(change(tx("Priority"), from, to), author), priorityIcon(to)];
    case "assignee": {
      const now = !to ? tx("Assigned to nobody") : to === YOU ? tx("Assigned to **you**") : tx`Assigned to **${to}**`;
      return [by(now, author), "api-person"];
    }
    case "sprint":
      return [by(change(tx("Sprint"), from, to), author), "ticket-sprint"];
    case "fixVersion":
      return [by(change(tx("Fix version"), from, to), author), "tag"];
    case "description":
      return [by(tx("Description changed"), author), "edit"];
    case "criteria":
      return [by(tx("Acceptance criteria changed"), author), "edit"];
    case "attachment": {
      const file = to ?? from ?? text;
      if (!file) return null;
      return [by(to || !from ? tx`Attached **${file}**` : tx`Removed the file **${file}**`, author), "paperclip"];
    }
    case "link": {
      const other = to ?? from;
      if (!other) return text ? [by(text, author), "code-link"] : null;
      return [by(to ? tx`Linked to **${other}**` : tx`No longer linked to **${other}**`, author), "code-link"];
    }
    default:
      return null;
  }
}

function jiraLines(events: readonly JiraActivity[]): Ranked[] {
  return events.flatMap((e, i): Ranked[] => {
    const atMs = jiraTime(e.at);
    const told = toldByJira(e);
    if (atMs === null || !told) return [];
    return [
      {
        id: `jira:${e.kind}:${atMs}:${e.to ?? e.from ?? i}`,
        atMs,
        kind: "jira",
        who: nameOf(e.author),
        icon: icon(told[1]),
        text: told[0],
        ...(e.kind === "link" && e.text && { detail: e.text }),
        open: () => void openExternalUrl(e.url),
        named: true,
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
function ticketLines(detail: TaskDetail | null, events: readonly JiraActivity[]): Ranked[] {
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
    const moved = from ? change("Jira", from, m.to) : tx`Jira **${m.to}**`;
    return {
      id: `ticket:${m.atMs}:${m.to}`,
      atMs: m.by === "outside" && told ? told.atMs : m.atMs,
      kind: "jira",
      who: m.by === "you" ? tx(YOU) : m.by === "lead" ? tx("Lead") : nameOf(m.who ?? told?.event.author ?? null),
      icon: icon("ticket"),
      text: m.by === "you" ? tx`${moved}, from here` : moved,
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
    text: change("Jira", e.from, e.to),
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
    const [status, word] = [tx("Status"), tx(stateWord(state))];
    const moved = from ? change(status, tx(stateWord(from)), word) : tx`${status} **${word}**`;
    const { landing } = detail;
    const version = state === "done" && landing && near(landing.atMs, atMs) ? landing.version : null;
    const made = state === "testing" && detail.candidates.find((c) => near(c.atMs, atMs));
    const role = made ? roleOf(made.by, detail, { members: [] }) : null;
    lines.push({
      id: `status:${atMs}:${state}`,
      atMs,
      kind: "status",
      who: role === null ? "" : tx(role === "person" ? YOU : ROLE_WORDS[role]),
      icon: createElement(StatusGlyph, { state, size: 12 }),
      text: version === null ? moved : tx`${moved}, version ${version}`,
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
  const paths = new Set(sheet.commits.flatMap((c) => c.files.map((f) => f.path)));
  const files = t("factory.details.files", { count: paths.size });
  // What still waits for the person is not left out yet.
  const out = sheet.left.filter((l) =>
    l.decision ? l.decision !== "included" : l.reason !== "eitherWay" && l.reason !== "secret",
  ).length;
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

function pullRequestLines({ card, landing, moves }: TaskDetail): Ranked[] {
  const pr = card.pullRequest;
  const doneMs = landing?.atMs ?? moves?.findLast((m) => m.state === "done")?.atMs;
  const merged = (text: string): Ranked[] =>
    doneMs === undefined
      ? []
      : [{ id: "merged", atMs: doneMs, kind: "pullRequest", who: "", icon: icon("git-merge"), text, rank: 7 }];
  if (!pr) return landing ? merged(tx`Merged into ${code(landing.branch)}`) : [];
  const open = pr.url ? { open: () => void openExternalUrl(pr.url!) } : {};
  const opened: Ranked = {
    id: "opened",
    atMs: pr.openedMs,
    kind: "pullRequest",
    // The factory opens it for a try of the team's.
    who: pr.candidate ? tx("Lead") : "",
    icon: icon("toolwindow-pull-requests"),
    text: tx`Pull request **${pr.id}** opened`,
    detail: pr.title,
    ...open,
    rank: 6,
  };
  return [
    ...(pr.openedMs > 0 ? [opened] : []),
    ...(pr.state === "merged"
      ? merged(tx`Pull request **${pr.id}** merged into ${code(pr.target)}`).map((l) => ({ ...l, ...open }))
      : []),
  ];
}

function decisionLines({ decisions }: TaskDetail): Ranked[] {
  return decisions.flatMap((d): Ranked[] => {
    if (d.state !== "answered" || d.answeredMs === null || !d.answer) return [];
    const said = (d.options.find((o) => o.id === d.answer)?.label ?? d.answer).trim().split("\n")[0]!;
    const answer = withNames(
      worded(said.length > LONGEST_ANSWER ? `${said.slice(0, LONGEST_ANSWER).trimEnd()}…` : said),
    );
    return [
      {
        id: `decision:${d.id}`,
        atMs: d.answeredMs,
        kind: "decision",
        who: tx(YOU),
        icon: createElement(RoleFace, { role: "person", size: 14 }),
        text: tx`You answered **${answer}**`,
        detail: withNames(inOneVoice(d.question)),
        named: true,
        rank: 9,
      },
    ];
  });
}

/** Newest first. `jira` is what `useJiraHistory` read of the page's ticket. */
export function historyLines(page: PageOf, jira: readonly JiraActivity[]): HistoryLine[] {
  const detail = page.kind === "ticket" ? null : page.detail;
  const issue = page.kind === "ticket" ? page.dossier?.issue : undefined;
  const lines = [...jiraLines(jira), ...ticketLines(detail, jira)];
  // The ticket says when it was made, and not who made it: its reporter can be somebody else.
  const createdMs = jira.some((e) => e.kind === "created") ? null : jiraTime(issue?.created);
  if (createdMs !== null)
    lines.push({
      id: "created",
      atMs: createdMs,
      kind: "jira",
      who: "",
      icon: icon("ticket"),
      text: tx("The ticket was created"),
      named: true,
      rank: 0,
    });
  if (detail) {
    const back = sentBackLines(detail);
    lines.push(
      ...linkedLines(detail.changes),
      ...workspaceLine(detail),
      ...commitLine(detail),
      ...back,
      ...statusLines(detail, back),
      ...pullRequestLines(detail),
      ...decisionLines(detail),
    );
  }
  return lines.sort((a, b) => b.atMs - a.atMs || b.rank - a.rank).map(({ rank: _, ...line }) => line);
}
