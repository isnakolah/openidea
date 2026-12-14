/**
 * What's New for local dogfood builds: the commits since the build installed before this one,
 * as Markdown the app shows on its first start (src/features/whats-new). `pnpm dogfood:local`
 * bakes them into the frontend through `VITE_DOGFOOD_BUILD` and records each install's commit.
 * Claude Code's CLI, when installed, writes an overview that leads the notes.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";

export interface DogfoodCommit {
  sha: string;
  subject: string;
  /** Also on the upstream branch: it came in with a merge, not from this fork. */
  upstream: boolean;
}

export interface DogfoodInstallRecord {
  commit: string;
  installedAt: string;
}

const SECTIONS = [
  { types: ["feat", "wip"], title: "New" },
  { types: ["fix"], title: "Fixes" },
  { types: ["perf"], title: "Faster" },
] as const;

const SUBJECT = /^(\w+)(?:\(([^)]*)\))?!?:\s*(.+?)(?:\s+\(#(\d+)\))?$/;

/** `feat(agents): choose a model (#12)` as a list item: `**Agents:** Choose a model ([#12](…/pull/12))`. */
export function noteLine(subject: string, pullUrl: string | null): { type: string; line: string } | null {
  const match = SUBJECT.exec(subject.trim());
  if (!match) return null;
  const [, type = "", scope, text = "", pr] = match;
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);
  const area = scope ? `**${scope.charAt(0).toUpperCase() + scope.slice(1)}:** ` : "";
  const link = pr ? (pullUrl ? ` ([#${pr}](${pullUrl}/${pr}))` : ` (#${pr})`) : "";
  return { type: type.toLowerCase(), line: `- ${area}${sentence}${link}` };
}

function group(commits: readonly DogfoodCommit[], pullUrl: string | null): string[] {
  const lines: string[] = [];
  let other = 0;
  const byType = new Map<string, string[]>();
  for (const commit of commits) {
    const note = noteLine(commit.subject, pullUrl);
    const section = note && SECTIONS.find((s) => (s.types as readonly string[]).includes(note.type));
    if (!note || !section) {
      other++;
      continue;
    }
    byType.set(section.title, [...(byType.get(section.title) ?? []), note.line]);
  }
  for (const { title } of SECTIONS) {
    const items = byType.get(title);
    if (!items?.length) continue;
    lines.push(`### ${title}`, "", ...items.sort((a, b) => a.localeCompare(b)), "");
  }
  if (other) lines.push(`_And ${other} other commit${other === 1 ? "" : "s"}: tests, docs and upkeep._`, "");
  return lines;
}

/** The notes: this fork's commits first, then those that came from upstream. Empty without commits. */
export function formatDogfoodNotes(
  commits: readonly DogfoodCommit[],
  options: { since: string; pullUrl: string | null; merges?: readonly string[] },
): string {
  const merges = options.merges ?? [];
  if (!commits.length && !merges.length) return "";
  const ours = commits.filter((c) => !c.upstream);
  const theirs = commits.filter((c) => c.upstream);
  const lines = [`Changes since the dogfood build of \`${options.since}\`.`, ""];
  if (ours.length || merges.length) lines.push("## Our changes", "");
  // A merge's own work (conflicts resolved, the two sides fitted together) is only in its message.
  if (merges.length) lines.push("### Merged", "", ...merges.map((m) => `- ${m}`), "");
  if (ours.length) lines.push(...group(ours, null));
  if (theirs.length) lines.push("## From upstream", "", ...group(theirs, options.pullUrl));
  return lines.join("\n").trimEnd() + "\n";
}

function git(root: string, args: string[]): string | null {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** `https://github.com/<owner>/<repo>/pull` of the upstream remote, when it is on GitHub. */
export function pullUrlOf(remoteUrl: string | null): string | null {
  const match = remoteUrl?.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/);
  return match ? `https://github.com/${match[1]}/pull` : null;
}

export function readInstallRecord(path: string): DogfoodInstallRecord | null {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Partial<DogfoodInstallRecord>;
    return typeof value.commit === "string" && value.commit
      ? { commit: value.commit, installedAt: String(value.installedAt ?? "") }
      : null;
  } catch {
    return null;
  }
}

export function writeInstallRecord(path: string, commit: string, now: Date = new Date()) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ commit, installedAt: now.toISOString() }, null, 2) + "\n");
}

/**
 * The commit the installed build came from: the recorded install, or for an install made before
 * installs were recorded, the last commit of HEAD's line from before the app was installed.
 */
export function previousBuildCommit(root: string, recordPath: string, installPath: string): string | null {
  const recorded = readInstallRecord(recordPath)?.commit;
  if (recorded && git(root, ["cat-file", "-e", `${recorded}^{commit}`]) !== null) return recorded;
  if (!existsSync(installPath)) return null;
  const installed = statSync(installPath).mtime.toISOString();
  return git(root, ["rev-list", "-1", "--first-parent", `--before=${installed}`, "HEAD"]) || null;
}

const OVERVIEW_PROMPT = `You write the overview at the top of the What's New page of an IDE build that its developer installs for daily use. You are given the build's change list (Markdown, grouped by our changes and upstream's) and the messages of the merges.

Write only this Markdown, with no preamble and no closing remarks:

1. A lead paragraph of two or three sentences: what this build is about as a whole.
2. Three to six themed sections, ordered by how much they change daily work. Each is a "### " heading naming the theme, one sentence on why it matters, then up to five bullets. Each bullet starts with the feature in bold, then a dash and what you can now do, in one line.
3. If the merges changed how our own features behave, end with a "### Our features after the merge" section listing those changes the same way.

Rules: use only facts from the input; never invent features. Plain, concrete English addressed to the user ("you can now…"). No pull request numbers, commit hashes, emoji or marketing words. Leave out tests, chores and minor fixes unless they fix something a user would notice.`;

/** Headings the overview may use sit under the page's own; a leading Overview heading is the page's. */
export function tidyOverview(text: string): string {
  return text
    .trim()
    .replace(/^#{1,2}\s+overview\s*\n+/i, "")
    .replace(/^#{1,2}(?=\s)/gm, "###")
    .trim();
}

/** The notes led by `overview`, after their first line (which names the build compared with). */
export function withOverview(notes: string, overview: string | null): string {
  if (!overview?.trim()) return notes;
  const [first = "", ...rest] = notes.split("\n");
  return [first, "", "## Overview", "", tidyOverview(overview), "", "---", "", ...rest]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

/**
 * An overview of the changes written by Claude Code's CLI (`claude -p`, no tools, run outside the
 * repository), or null when it is missing, switched off with `DOGFOOD_NOTES_AI=0`, or fails.
 */
export function aiOverview(input: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!input.trim() || env.DOGFOOD_NOTES_AI === "0") return null;
  const args = ["-p", "--tools", "", "--no-session-persistence", "--strict-mcp-config", "--output-format", "text"];
  if (env.DOGFOOD_NOTES_MODEL?.trim()) args.push("--model", env.DOGFOOD_NOTES_MODEL.trim());
  args.push("--system-prompt", OVERVIEW_PROMPT, "Write the overview of this build.");
  console.log("Writing the What's New overview with Claude...");
  const result = spawnSync(env.DOGFOOD_NOTES_CLAUDE?.trim() || "claude", args, {
    cwd: tmpdir(),
    input,
    encoding: "utf8",
    timeout: 5 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const text = result.status === 0 ? result.stdout.trim() : "";
  if (!text) {
    const why = result.error?.message ?? (result.stderr?.trim().split("\n").pop() || `exit ${result.status}`);
    console.log(`No What's New overview (${why}); the notes list the changes only.`);
    return null;
  }
  return text;
}

/** This build's `VITE_DOGFOOD_BUILD`: its commit and the notes since `since` (none on a first install). */
export function dogfoodBuildInfo(root: string, since: string | null): { commit: string; notes: string } | null {
  const commit = git(root, ["rev-parse", "--short", "HEAD"]);
  if (!commit) return null;
  if (!since) return { commit, notes: "" };
  const log = git(root, ["log", "--no-merges", "--format=%H%x09%s", `${since}..HEAD`]) ?? "";
  // Commits upstream also has came in with a merge; without an upstream remote, all are ours.
  const inUpstream = new Set(
    (git(root, ["rev-list", "--no-merges", `${since}..upstream/main`]) ?? "").split("\n").filter(Boolean),
  );
  const commits = log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", subject = ""] = line.split("\t");
      return { sha, subject, upstream: inUpstream.has(sha) };
    });
  const short = git(root, ["rev-parse", "--short", since]) ?? since;
  const merges = (git(root, ["log", "--merges", "--first-parent", "--format=%s", `${since}..HEAD`]) ?? "")
    .split("\n")
    .filter(Boolean);
  const notes = formatDogfoodNotes(commits, {
    since: short,
    merges,
    pullUrl: pullUrlOf(git(root, ["remote", "get-url", "upstream"])),
  });
  if (!notes) return { commit, notes };
  const mergeMessages = git(root, ["log", "--merges", "--first-parent", "--format=%B%n---", `${since}..HEAD`]) ?? "";
  const input = mergeMessages ? `${notes}\n# Merge messages\n\n${mergeMessages}\n` : notes;
  return { commit, notes: withOverview(notes, aiOverview(input)) };
}
