/**
 * What was said about the lines of a change, as comment cards: the Reviewer's notes, and the
 * comments of the pull request that started a round. Only this file knows which fields of the
 * task's record they come from.
 */
import { tx } from "@/platform/i18n";
import type { Member, Message, Role, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { askLeadAbout } from "../board/leadAsk";
import type { CommentCardView } from "../shared/CommentCard";
import { personLabel } from "../shared/ui";
import { act } from "../store";
import { askTeamAboutLine } from "./askLine";

/** A line of the team's own exchange about a line of code. */
export interface AgentLine {
  id: string;
  /** "Reviewer → Builder 1". */
  who: string;
  text: string;
}

export interface ChangesThread {
  /** As the change names the file. */
  path: string;
  /** 1-based, in the file after the change. */
  line: number;
  view: CommentCardView;
  talk: readonly AgentLine[];
}

interface Note {
  id: string;
  message: Message;
  path: string;
  line: number;
  body: string;
  replies: Message[];
  talk: Message[];
}

const PLACE = /([^\s`'"<>(),;:]+\.\w+):(\d+)/g;
/** What stands around a place that begins a line: a list mark, backticks, a colon. */
const LEAD_IN = /^[\s*`-]*$/;
const LEAD_OUT = /^[`*]*\s*[:–—-]?\s*/;

/** The changed file that `name` means: its path, or the end of one path only. */
export function fileNamed(name: string, files: readonly string[]): string | null {
  const wanted = name.replace(/\\/g, "/").replace(/^\.?\/+/, "");
  if (files.includes(wanted)) return wanted;
  const ends = files.filter((f) => f.endsWith(`/${wanted}`) || wanted.endsWith(`/${f}`));
  return ends.length === 1 ? ends[0]! : null;
}

/** The first line of a changed file that `text` names, and what is said after it. */
function placeIn(text: string, files: readonly string[]): { path: string; line: number; rest: string } | null {
  for (const match of text.matchAll(PLACE)) {
    const path = fileNamed(match[1]!, files);
    if (!path) continue;
    const said = LEAD_IN.test(text.slice(0, match.index))
      ? text.slice(match.index + match[0].length).replace(LEAD_OUT, "")
      : "";
    return { path, line: Number(match[2]), rest: said || text };
  }
  return null;
}

/** One message may hold several notes, each on a line of its own that names its place. */
function notesOf(message: Message, files: readonly string[]): Note[] {
  const parts: string[][] = [];
  for (const line of message.text.split("\n")) {
    if (placeIn(line, files) || !parts.length) parts.push([line]);
    else parts[parts.length - 1]!.push(line);
  }
  const placed = parts.filter(([first]) => placeIn(first!, files));
  const texts = placed.length > 1 ? placed.map((p) => p.join("\n").trim()) : [message.text.trim()];
  return texts.flatMap((text, i) => {
    const at = placeIn(text, files);
    if (!at) return [];
    const id = texts.length > 1 ? `${message.id}:${i}` : message.id;
    return [{ id, message, path: at.path, line: at.line, body: at.rest, replies: [], talk: [] }];
  });
}

/** The candidate that was there when something was said. */
const candidateAt = (detail: TaskDetail, ms: number): string | undefined =>
  detail.candidates.findLast((c) => c.atMs <= ms)?.letter;

type RoleOf = (name: string) => Role | null;

/** The notes of the team on candidate `letter`, with the answers and the agents' own exchange. */
function teamNotes(detail: TaskDetail, letter: string, files: readonly string[], role: RoleOf): Note[] {
  const said = detail.messages.filter(
    (m) => m.author !== "Factory" && (m.candidate ?? candidateAt(detail, m.atMs)) === letter,
  );
  // What the Reviewer writes to another agent is their exchange, unless it is all there is about the line.
  const betweenAgents = (m: Message) =>
    m.deliveries.length > 0 && m.deliveries.every((d) => d.to !== "You" && role(d.member ?? d.to) !== "lead");
  const reviews = said.filter((m) => role(m.author) === "reviewer");
  const plain = reviews.filter((m) => !betweenAgents(m)).flatMap((m) => notesOf(m, files));
  const isNote = (m: Message) => {
    if (!reviews.includes(m)) return false;
    const at = placeIn(m.text, files);
    return !!at && (!betweenAgents(m) || !plain.some((n) => n.path === at.path && n.line === at.line));
  };

  const notes: Note[] = [];
  /** The note a message belongs to, and whether as the agents' own talk. */
  const belongs = new Map<string, { note: Note; talk: boolean }>();
  /** An answer goes where the message it answers went. */
  const joins = (m: Message): boolean => {
    const answered = m.replyTo === null ? undefined : belongs.get(m.replyTo);
    if (!answered) return false;
    belongs.set(m.id, answered);
    (answered.talk ? answered.note.talk : answered.note.replies).push(m);
    return true;
  };
  for (const m of said) {
    if (joins(m) || !isNote(m)) continue;
    const found = notesOf(m, files);
    notes.push(...found);
    if (found[0]) belongs.set(m.id, { note: found[0], talk: false });
  }
  for (const m of said) {
    if (belongs.has(m.id) || joins(m) || m.author === "You") continue;
    const at = placeIn(m.text, files);
    const note = at && notes.find((n) => n.path === at.path && n.line === at.line);
    if (!note) continue;
    belongs.set(m.id, { note, talk: true });
    note.talk.push(m);
  }
  return notes;
}

async function resolveNote(message: string, line: number) {
  if (await act({ type: "resolvePin", message }))
    notifications().notify({ level: "info", title: tx`The note on line ${line} is resolved` });
}

const PULL_REQUEST_ROUND = /^Review comments on pull request (\d+):/;
const COMMENT = /^(.+?) on (.+?):(\d+): ([\s\S]*)$/;

/** The pull request's comments that were written on candidate `letter`: each started a round. */
function pullRequestThreads(detail: TaskDetail, letter: string, files: readonly string[]): ChangesThread[] {
  const pr = detail.card.pullRequest;
  if (!pr) return [];
  const url = pr.url;
  return detail.rounds.flatMap((round) => {
    const start = detail.messages.find((m) => m.kind === "round" && m.atMs === round.askedMs);
    if (!PULL_REQUEST_ROUND.test(start?.text ?? "") || candidateAt(detail, round.askedMs) !== letter) return [];
    const answer = detail.candidates.find((c) => c.atMs > round.askedMs);
    return round.asked.flatMap((asked, i): ChangesThread[] => {
      const [, author, name, line, body] = COMMENT.exec(asked) ?? [];
      const path = name && fileNamed(name, files);
      if (!author || !path) return [];
      return [
        {
          path,
          line: Number(line),
          talk: [],
          view: {
            id: `round-${round.number}:${i}`,
            source: "pullRequest",
            author,
            whenMs: round.askedMs,
            ref: url ? { label: String(pr.id), open: () => void openExternalUrl(url) } : null,
            body: body ?? "",
            replies: [],
            state: answer
              ? { label: tx`Answered in ${answer.letter}`, tone: "ok" }
              : { label: tx("The team is on it"), tone: "info" },
            askLead: () => askLead(detail.card.id, path, Number(line), body ?? ""),
          },
        },
      ];
    });
  });
}

const askLead = (task: number, path: string, line: number, body: string) =>
  askLeadAbout({ label: `${path.split("/").pop()}:${line}`, text: `${path}:${line}\n${body}`, task });

/** The open threads on candidate `letter`, in the order of `files` and their lines. */
export function changesThreads(
  detail: TaskDetail,
  letter: string,
  files: readonly string[],
  members: readonly Member[] = detail.people,
): ChangesThread[] {
  const known = (name: string) => members.find((m) => m.name === name) ?? detail.people.find((m) => m.name === name);
  const role: RoleOf = (name) => known(name)?.role ?? (/^reviewer\b/i.test(name) ? "reviewer" : null);
  const label = (name: string) => personLabel(name, known(name));
  const task = detail.card.id;
  const team = teamNotes(detail, letter, files, role)
    .filter(({ message }) => message.pin?.state !== "resolved")
    .map(({ id, message, path, line, body, replies, talk }): ChangesThread => ({
      path,
      line,
      talk: talk.map((m) => {
        const to = m.deliveries[0];
        return {
          id: m.id,
          who: to ? `${label(m.author)} → ${label(to.member ?? to.to)}` : label(m.author),
          text: m.text,
        };
      }),
      view: {
        id,
        source: "teamReview",
        author: label(message.author),
        role: "reviewer",
        whenMs: message.atMs,
        body,
        replies: replies.map((m) => ({
          id: m.id,
          author: m.author === "You" ? tx("You") : label(m.author),
          role: m.author === "You" ? null : role(m.author),
          whenMs: m.atMs,
          body: m.text,
        })),
        state: { label: tx("Not blocking"), tone: "info" },
        reply: () => askTeamAboutLine({ task, path, line }),
        askLead: () => askLead(task, path, line, body),
        // Only a pinned message keeps whether it is settled.
        ...(message.pin ? { resolve: () => void resolveNote(message.id, line) } : {}),
      },
    }));
  return [...team, ...pullRequestThreads(detail, letter, files)].sort(
    (a, b) => files.indexOf(a.path) - files.indexOf(b.path) || a.line - b.line,
  );
}
