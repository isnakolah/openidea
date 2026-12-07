/** How runs an agent task started are named: after the work item its branch is for. */

/** A segment that starts with the issue number: `8447-exhaustiveness`, `#12`. */
const NUMBER_SEGMENT = /^#?(\d{1,7})(?:[-_.]|$)/;
/** A segment that starts with a key: `eng-212-…`, `GH-31`, `fix-8423-…`. */
const PREFIXED_SEGMENT = /^([a-z][a-z0-9]{1,9})[-_](\d{1,7})(?:[-_.]|$)/i;
/** A date such as `2024-05-…`, which isn't an issue. */
const DATE_SEGMENT = /^\d{4}-\d{2}(?:[-_.]|$)/;
/** Words that introduce an issue number of the repository's own tracker. */
const NUMBER_WORDS = new Set([
  "gh",
  "issue",
  "issues",
  "fix",
  "fixes",
  "bug",
  "bugfix",
  "hotfix",
  "feat",
  "feature",
  "agent",
  "chore",
  "task",
  "pr",
  "refs",
  "closes",
]);
/** Words followed by a number that names no issue. */
const NOT_KEYS = new Set([
  "release",
  "rc",
  "version",
  "build",
  "step",
  "phase",
  "part",
  "week",
  "sprint",
  "day",
  "wip",
  "auto",
]);

/** The issue key a branch name carries: `agent/8447-…` → `#8447`, `eng-212-…` → `ENG-212`; null when none. */
export function branchIssueKey(branch: string | null | undefined): string | null {
  if (!branch) return null;
  for (const segment of branch.split("/")) {
    if (DATE_SEGMENT.test(segment)) continue;
    const numbered = NUMBER_SEGMENT.exec(segment);
    if (numbered) return `#${Number(numbered[1])}`;
    const prefixed = PREFIXED_SEGMENT.exec(segment);
    if (!prefixed) continue;
    const word = prefixed[1]!.toLowerCase();
    if (NUMBER_WORDS.has(word)) return `#${Number(prefixed[2])}`;
    if (NOT_KEYS.has(word)) continue;
    return `${word.toUpperCase()}-${Number(prefixed[2])}`;
  }
  return null;
}

/**
 * The work item a branch is for: `agent/8447-fix-crash` or `fix/8423-…` → `#8447`,
 * `eng-212-login` → `ENG-212`; any other branch is its own name.
 */
export function workItemKey(branch: string): string {
  return branchIssueKey(branch) ?? branch.trim();
}

/** The label of a run an agent task started: `<work item> · <name>`, or the name when the task has no branch. */
export function agentRunLabel(name: string, key: string | null | undefined): string {
  return key ? `${key} · ${name}` : name;
}
