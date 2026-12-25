/** What a Jira ticket's page shows, read from the ticket as Jira gave it and from its task. */
import { t, tx } from "@/platform/i18n";
import type {
  AdoThread,
  AdoThreadStatus,
  JiraComment,
  JiraDossier,
  JiraIssue,
  JiraStatus,
  TaskDetail,
  TaskState,
} from "@/platform/ipc";
import type { CommentAction, CommentCardView } from "../shared/CommentCard";
import { duration, whenShort } from "../shared/format";
import { checkState, currentCandidate } from "./places";

/** Jira writes its zone as `+0000`, which WebKit does not read. */
export function jiraTime(iso: string | null | undefined): number | null {
  const ms = iso ? Date.parse(iso.replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

const MINUTE = 60_000;
/** Longer ago than this the day says more than the hours do. */
const HALF_DAY = 12 * 60 * MINUTE;

/** How long ago something was, in one form on the whole page: `ago` gets "5 min", `on` gets "yesterday" or "20 Dec". */
export function agoIn(
  ms: number,
  now: number,
  say: { fresh: () => string; ago: (age: string) => string; on: (date: string) => string },
): string {
  if (now - ms < MINUTE) return say.fresh();
  return now - ms > HALF_DAY ? say.on(whenShort(ms)) : say.ago(duration(now - ms));
}

/** "just now", "5 min ago", and the day once it is over. */
export const ago = (ms: number, now: number): string =>
  agoIn(ms, now, { fresh: () => tx("just now"), ago: (age) => tx`${age} ago`, on: (date) => date });

/** The board's column a Jira status looks like; its glyph is the same everywhere. */
export function columnOf(status: JiraStatus): TaskState {
  const word = status.name.toLowerCase();
  if (status.category === "done") return "done";
  if (word.includes("review")) return "review";
  if (/test|qa|verif/.test(word)) return "testing";
  return status.category === "indeterminate" ? "building" : "planned";
}

const HEADING = /^(#{1,6}) +(.*)$/;
/** The text alone, without list marks and spaces, to compare what two readings of it say. */
const letters = (text: string) => text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "").replace(/[\s·]+/g, "");

/**
 * The description without its acceptance criteria, which have their own place. It stays whole when
 * that section says anything the list of criteria does not.
 */
function withoutCriteria({ description, sections, acceptance }: JiraIssue): string {
  const text = description ?? "";
  const own = sections.find((s) => /^acceptance criteri/i.test(s.heading.replace(/[*_`]/g, "").trim()));
  if (!own || letters(own.markdown) !== letters(acceptance.join("\n"))) return text;
  const lines = text.split("\n");
  const heads = lines.map((l) => HEADING.exec(l));
  const from = heads.findIndex((h) => h !== null && h[1]!.length === own.level && h[2]!.trim() === own.heading);
  if (from < 0) return text;
  const to = heads.findIndex((h, i) => i > from && h !== null);
  return [...lines.slice(0, from), ...(to < 0 ? [] : lines.slice(to))].join("\n").trim();
}

/** A picture or file in the text needs Jira's sign-in, so it is shown by its name and opens in Jira. */
function withFiles(text: string, { attachments }: JiraDossier): string {
  return text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (whole, alt: string, src: string) => {
    if (/^https?:/i.test(src)) return whole;
    const file = attachments.find((a) => a.filename === src);
    if (!file) return `*${alt || src}*`;
    const url = file.url.replace(/[\s()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return `![${alt || src}](${url})`;
  });
}

export const descriptionOf = (dossier: JiraDossier) => withFiles(withoutCriteria(dossier.issue), dossier);

/** The texts of one reading share one map: what is drawn from it is kept as long as that. */
const peoples = new WeakMap<JiraDossier | AdoThread, ReadonlyMap<string, string>>();

/** The people around a ticket by their login, for the mentions in its texts. */
export function peopleOf(dossier: JiraDossier): ReadonlyMap<string, string> {
  const kept = peoples.get(dossier);
  if (kept) return kept;
  const { issue, comments } = dossier;
  const people = [issue.assignee, issue.reporter, ...comments.map((c) => c.author)];
  const names = new Map(people.flatMap((p) => (p?.name ? [[p.name, p.displayName] as const] : [])));
  peoples.set(dossier, names);
  return names;
}

interface Criterion {
  text: string;
  /** A check of the task says the same, and it passed. */
  passed: boolean;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Each criterion with how its check stands. `matched` counts those the task has a check for. */
export function criteriaOf(issue: JiraIssue, task: TaskDetail | null): { list: Criterion[]; matched: number } {
  const letter = task ? currentCandidate(task)?.letter : undefined;
  let matched = 0;
  const list = issue.acceptance.map((text) => {
    const check = task?.checks.find((c) => words(c.text) === words(text));
    if (check) matched++;
    return { text, passed: !!check && checkState(check, letter) === "passed" };
  });
  return { list, matched };
}

interface CommentTools {
  ticket: string;
  /** The task that works on the ticket. */
  task: TaskDetail | null;
  openJira: (url: string) => void;
  copy: (text: string) => void;
  /** Left out while Jira can't be read or the factory only shows its record. */
  reply?: (comment: JiraComment) => void;
  sendToTeam?: (comment: JiraComment) => void;
  askLead?: (comment: JiraComment) => void;
}

/** A comment that shows under the one it answers, in the task's record of that. */
const isReply = (task: TaskDetail | null, c: JiraComment) =>
  !!task?.comments?.some((r) => r.source === "jira" && r.replies.some((reply) => reply.id === `jira:${c.id}`));

/** The files Jira has that no text on the page links to. */
export function looseFiles({ issue, comments, attachments }: JiraDossier): JiraDossier["attachments"] {
  const texts = [issue.description ?? "", ...comments.map((c) => c.markdown)];
  return attachments.filter((a) => !texts.some((t) => t.includes(`](${a.filename})`)));
}

const RELATIONS: Readonly<Record<string, string>> = {
  blocks: "Blocks",
  "is blocked by": "Is blocked by",
  "relates to": "Relates to",
  "is duplicated by": "Is duplicated by",
  clones: "Clones",
  "is cloned by": "Is cloned by",
  causes: "Causes",
  "is caused by": "Is caused by",
};

/** Jira's own relations in the language of the window; one an administrator made stays as it is. */
export function relationOf(relation: string): string {
  const name = relation.trim().toLowerCase();
  // "Duplicates" alone names copied code elsewhere in the IDE.
  if (name === "duplicates") return t("factory.duplicates");
  const known = RELATIONS[name];
  return known ? tx(known) : relation.charAt(0).toUpperCase() + relation.slice(1);
}

/** The ticket's comments as cards, the oldest first. */
export function commentCards(dossier: JiraDossier, tools: CommentTools): CommentCardView[] {
  const { comments, me } = dossier;
  const mine = (c: JiraComment) => me !== null && c.author?.name === me;
  const lastOwn = comments.reduce((at, c, i) => (mine(c) ? i : at), -1);
  return comments.flatMap((c, i): CommentCardView[] => {
    if (isReply(tools.task, c)) return [];
    const asksMe = me !== null && c.mentions.includes(me);
    const sent = !!tools.task?.messages.some((m) => m.text.includes(c.url));
    const answered = i < lastOwn;
    const more: CommentAction[] = [
      { id: "copyLink", label: tx("Copy Link"), run: () => tools.copy(c.url) },
      { id: "open", label: tx("Open in Jira"), run: () => tools.openJira(c.url) },
    ];
    const state: CommentCardView["state"] = mine(c)
      ? { label: tx("Posted in Jira"), tone: "ok" }
      : sent
        ? { label: tx("Being worked on"), tone: "info", mark: "work", note: tx("Sent to the team.") }
        : answered
          ? { label: tx("Answered"), tone: "ok" }
          : asksMe
            ? { label: tx("Waits for you"), tone: "warn" }
            : { label: t("factory.new"), tone: "info" };
    const view: CommentCardView = {
      id: c.id,
      source: "jira",
      author: mine(c) ? tx("You") : (c.author?.displayName ?? tx("Someone")),
      whenMs: jiraTime(c.created),
      ref: { label: tools.ticket, tip: tx`Written in Jira, on ${tools.ticket}`, open: () => tools.openJira(c.url) },
      tag: asksMe && !mine(c) ? { label: tx("Mentions you"), tone: "info" } : null,
      body: withFiles(c.markdown, dossier),
      people: peopleOf(dossier),
      files: dossier.attachments,
      replies: [],
      state,
      reply: tools.reply && !mine(c) ? () => tools.reply!(c) : undefined,
      sendToTeam: tools.sendToTeam && tools.task && !sent && !mine(c) ? () => tools.sendToTeam!(c) : undefined,
      askLead: tools.askLead ? () => tools.askLead!(c) : undefined,
      more,
    };
    return [view];
  });
}

const THREAD: Record<AdoThreadStatus, string> = {
  active: "Active",
  pending: "Pending",
  fixed: "Resolved",
  wontFix: "Won't fix",
  closed: "Closed",
  byDesign: "By design",
  unknown: "Unknown",
};
const isOpen = (t: AdoThread) => t.status === "active" || t.status === "pending";

/** What people wrote on a pull request, open threads first. */
export const peoplesThreads = (threads: readonly AdoThread[]): AdoThread[] =>
  threads
    .filter((t) => !t.system && t.comments.some((c) => c.kind === "text"))
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));

/** Azure DevOps mentions somebody by an id. */
function writersOf(thread: AdoThread): ReadonlyMap<string, string> {
  const kept = peoples.get(thread);
  if (kept) return kept;
  const names = new Map(thread.comments.map((c) => [c.author.id, c.author.displayName] as const));
  peoples.set(thread, names);
  return names;
}

/** `me`: how the host of the repository shows the person. */
export function threadCard(
  thread: AdoThread,
  pr: number,
  me: string | null,
  open: (url: string) => void,
  reply?: () => void,
): CommentCardView {
  const nameOf = (name: string) => (name === me ? tx("You") : name);
  const [first, ...rest] = thread.comments.filter((c) => c.kind === "text");
  const label = thread.status === "active" ? t("factory.thread.active") : tx(THREAD[thread.status]);
  const { anchor } = thread;
  // GitHub: a comment on the whole pull request is neither open nor resolved.
  const plain = thread.status === "unknown";
  const at = anchor?.right ?? anchor?.left;
  return {
    id: `pr:${pr}:${thread.id}`,
    source: "pullRequest",
    author: nameOf(first!.author.displayName),
    whenMs: jiraTime(first!.publishedAt),
    ref: { label: String(pr), open: () => open(thread.webUrl) },
    file: anchor && { path: anchor.path, line: at ? at.line + 1 : null, open: () => open(thread.webUrl) },
    thread: plain ? null : { status: label, closed: !isOpen(thread) },
    body: first!.content,
    people: writersOf(thread),
    replies: rest.map((c) => ({
      id: String(c.id),
      author: nameOf(c.author.displayName),
      whenMs: jiraTime(c.publishedAt),
      body: c.content,
    })),
    state: plain
      ? { label: "", tone: "muted", mark: null }
      : isOpen(thread)
        ? { label, tone: "info" }
        : { label, tone: "ok" },
    reply,
    more: [{ id: "open", label: tx("Open on the Pull Request"), run: () => open(thread.webUrl) }],
  };
}
