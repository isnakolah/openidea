/**
 * The commits an agent session's `commits` card plans, for the features whose buttons make them
 * (the commits card itself, the pull request draft's Create).
 */
import type { WorkflowCard } from "@/bindings";

const trimSlashes = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");

/** The absolute path of a card's file reference (relative to the session's `cwd` unless absolute). */
export function absolutePath(cwd: string, path: string): string {
  const p = path.replace(/\\/g, "/");
  if (p.startsWith("/") || /^[A-Za-z]:\//.test(p)) return p;
  return `${trimSlashes(cwd)}/${p.replace(/^\.\//, "")}`;
}

/** A commit the session's commits card plans (not made yet), with the changed files it takes. */
export interface PlannedCommit {
  subject: string;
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
    commits.push({ subject, message: body ? `${subject}\n\n${body}` : subject, files });
  }
  return commits.length ? { commits, rest: [...left] } : null;
}
