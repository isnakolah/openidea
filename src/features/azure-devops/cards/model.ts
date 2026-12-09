/** Pure helpers of the pull request cards: votes, checks, pull request numbers, file paths, review summaries. */
import type {
  AdoCheckState,
  AdoPolicyCheck,
  AdoReviewer,
  CardFileRef,
  CardLineComment,
  WorkflowCard,
} from "@/platform/ipc";

/** The votes a reviewer can give, as the vote buttons offer them. */
export const VOTE_CHOICES = [
  { vote: 10, label: "Approve" },
  { vote: 5, label: "With suggestions" },
  { vote: -5, label: "Wait for author" },
  { vote: -10, label: "Reject" },
] as const;

/** What a reviewer's vote says. */
export function voteText(vote: number): string {
  if (vote >= 10) return "Approved";
  if (vote > 0) return "Approved with suggestions";
  if (vote <= -10) return "Rejected";
  if (vote < 0) return "Waiting for the author";
  return "No vote yet";
}

/** A vote named by the agent (`approve`, `suggestions`, `wait`, `reject`) as a number; null when unknown. */
export function parseVote(v: string | null | undefined): number | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/^-?\d+$/.test(s)) {
    const n = Number(s);
    return [10, 5, 0, -5, -10].includes(n) ? n : null;
  }
  if (s.startsWith("approve") && s.includes("suggest")) return 5;
  if (s.includes("suggest")) return 5;
  if (s.startsWith("approve")) return 10;
  if (s.startsWith("wait")) return -5;
  if (s.startsWith("reject")) return -10;
  return null;
}

/** People first (groups vote through their members), required ones first. */
export function sortedReviewers(reviewers: readonly AdoReviewer[]): AdoReviewer[] {
  return reviewers
    .filter((r) => !r.isContainer)
    .sort(
      (a, b) =>
        Number(b.isRequired) - Number(a.isRequired) || a.identity.displayName.localeCompare(b.identity.displayName),
    );
}

export type Tone = "good" | "bad" | "pending" | "neutral";

export function checkTone(state: AdoCheckState): Tone {
  switch (state) {
    case "succeeded":
      return "good";
    case "failed":
    case "error":
      return "bad";
    case "pending":
    case "running":
      return "pending";
    case "notApplicable":
      return "neutral";
  }
}

export function checkStateText(state: AdoCheckState, expired = false): string {
  if (expired && (state === "pending" || state === "running")) return "Expired";
  switch (state) {
    case "succeeded":
      return "Passed";
    case "failed":
      return "Failed";
    case "error":
      return "Broken";
    case "pending":
      return "Queued";
    case "running":
      return "Running";
    case "notApplicable":
      return "Not applicable";
  }
}

/** The tone of a status the agent wrote in words (`approved`, `failed`, `queued`…). */
export function wordTone(status: string): Tone {
  const s = status.toLowerCase();
  if (/(approv|pass|succeed|ok\b|done|green)/.test(s)) return "good";
  if (/(reject|fail|error|broken|red)/.test(s)) return "bad";
  if (/(queue|run|pend|wait|progress)/.test(s)) return "pending";
  return "neutral";
}

/** Blocking policies first, then the rest; each kind once (several builds keep their names). */
export function sortedPolicies(policies: readonly AdoPolicyCheck[]): AdoPolicyCheck[] {
  return [...policies].sort((a, b) => Number(b.blocking) - Number(a.blocking) || a.name.localeCompare(b.name));
}

/** The pull request a card is about: `data.pr.id`, else "PR 1234" / "!1234" in its title. */
export function cardPrId(card: Pick<WorkflowCard, "title" | "data">): number | null {
  const data = card.data as { pr?: { id?: unknown } } | null;
  const id = Number(data?.pr?.id);
  if (Number.isInteger(id) && id > 0) return id;
  const m = /(?:\bPR\s*#?|!)(\d+)/i.exec(card.title ?? "");
  return m ? Number(m[1]) : null;
}

const trimSlashes = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");

/** The absolute path of a card's file reference (relative to the session's `cwd` unless absolute). */
export function absolutePath(cwd: string, path: string): string {
  const p = path.replace(/\\/g, "/");
  if (p.startsWith("/") || /^[A-Za-z]:\//.test(p)) return p;
  return `${trimSlashes(cwd)}/${p.replace(/^\.\//, "")}`;
}

/** The repository-relative path of a card's file reference; null when it is outside `root`. */
export function repoRelative(root: string, cwd: string, path: string): string | null {
  const abs = absolutePath(cwd, path);
  const r = trimSlashes(root);
  return abs.startsWith(`${r}/`) ? abs.slice(r.length + 1) : null;
}

/** `file.cs:42` for a reference (a 1-based line), the way the cards show it. */
export function fileRefLabel(ref: CardFileRef): string {
  const name = ref.path.split("/").pop() ?? ref.path;
  return ref.line ? `${name}:${ref.line}` : name;
}

/** What Send review will post, for the line under the button. */
export function reviewSummary(overall: string, comments: readonly CardLineComment[], vote: number | null) {
  return {
    overall: overall.trim() ? 1 : 0,
    lines: comments.filter((c) => c.text.trim()).length,
    vote: vote !== null,
  };
}

/** The Markdown description of a pull request from the draft's sections. */
export function prDescription(sections: readonly { heading: string; text: string }[]): string {
  return sections
    .filter((s) => s.text.trim())
    .map((s) => `## ${s.heading.trim()}\n\n${s.text.trim()}`)
    .join("\n\n");
}

/** A short commit id. */
export const shortSha = (sha: string | null | undefined) => (sha ? sha.slice(0, 8) : "");

/** A commit the session's commits card plans (not made yet), with the changed files it takes. */
export interface PlannedCommit {
  message: string;
  /** Absolute paths. */
  files: string[];
}

/**
 * Splits the changed files `changed` (absolute paths) into the commits the session's latest
 * commits card plans: its commits without a sha that list their files (`files: [path…]`,
 * relative to `cwd`). A planned commit none of whose files changed is left out; files no planned
 * commit names go into `rest`. Null when no card plans commits that take a changed file.
 */
export function planCommits(
  cards: readonly WorkflowCard[],
  cwd: string,
  changed: readonly string[],
): { commits: PlannedCommit[]; rest: string[] } | null {
  const card = cards.findLast((c) => c.kind === "commits" && c.state !== "dismissed");
  const list = (card?.data as { commits?: unknown } | null)?.commits;
  if (!Array.isArray(list)) return null;
  const left = new Set(changed.map(trimSlashes));
  const commits: PlannedCommit[] = [];
  for (const c of list as Record<string, unknown>[]) {
    const subject = typeof c?.subject === "string" ? c.subject.trim() : "";
    if (!subject || (typeof c.sha === "string" && c.sha.trim()) || !Array.isArray(c.files)) continue;
    const wanted = new Set(
      c.files.filter((f): f is string => typeof f === "string").map((f) => trimSlashes(absolutePath(cwd, f))),
    );
    const files = [...left].filter((f) => wanted.has(f));
    if (!files.length) continue;
    files.forEach((f) => left.delete(f));
    const body = typeof c.body === "string" ? c.body.trim() : "";
    commits.push({ message: body ? `${subject}\n\n${body}` : subject, files });
  }
  return commits.length ? { commits, rest: [...left] } : null;
}

/** What a `reviewThread` card is about, read permissively from what the agent sent. */
export interface ReviewThreadData {
  pr: number | null;
  threadId: number | null;
  /** Relative to the repository root (or the session folder), as the agent wrote it. */
  path: string | null;
  /** 1-based. */
  line: number | null;
  author: string | null;
  date: string | null;
  comment: string | null;
  status: string | null;
  suggestedReply: string | null;
  url: string | null;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const int = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim().replace(/^[!#]/, "")) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Reads `{pr, threadId, path, line, author, comment, status, suggestedReply}` and the shapes agents
 * send for it: `file {path, line}`, `text` for the comment, `pr {id}`, the ids in the thread's URL
 * (`…/pullrequest/8768?discussionId=66944`), "PR 8768" in the card's title.
 */
export function reviewThreadData(card: Pick<WorkflowCard, "title" | "data">): ReviewThreadData {
  const d = (card.data && typeof card.data === "object" ? card.data : {}) as Record<string, unknown>;
  const file = (d.file && typeof d.file === "object" ? d.file : {}) as Record<string, unknown>;
  const prField = d.pr && typeof d.pr === "object" ? (d.pr as Record<string, unknown>).id : d.pr;
  const url = str(d.url) ?? str((d.pr as Record<string, unknown> | undefined)?.url);
  const fromUrl = url ? /\/pullrequest\/(\d+)(?:[^#]*[?&]discussionId=(\d+))?/i.exec(url) : null;
  return {
    pr: int(prField) ?? int(d.prId) ?? int(fromUrl?.[1]) ?? cardPrId({ title: card.title, data: null }),
    threadId: int(d.threadId) ?? int(d.thread) ?? int(fromUrl?.[2]),
    path: str(d.path) ?? str(file.path),
    line: int(d.line) ?? int(file.line),
    author: str(d.author),
    date: str(d.date) ?? str(d.publishedAt),
    comment: str(d.comment) ?? str(d.text) ?? str(d.body),
    status: str(d.status),
    suggestedReply: str(d.suggestedReply) ?? str(d.reply) ?? str(d.draft),
    url,
  };
}
