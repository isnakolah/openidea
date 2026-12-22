/** Where a task is: the checkout to stand in and the page to show, by its state. */
import type { Candidate, Decision, FactoryHost, Grant, Member, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";

/** What the task's tab shows. */
export type TaskView = "place" | "candidate" | "history" | "links" | "changes" | "proof";

/** Data of a `factory.task` tab: plain JSON, kept with the editor's session. */
export interface TaskTab {
  task: number;
  view: TaskView;
  /** Candidate shown by `changes`, and the one it is compared with (`null`: where it started). */
  letter?: string;
  against?: string | null;
  /** A `Grant`'s id: `changes` shows only what was edited under it. */
  grant?: string;
  /** The evidence shown by `proof`. */
  proof?: Proof;
}

export type Opening =
  /** The task has a tab and nothing to stand in. */
  | { type: "page" }
  /** The window moves to the task's worktree, where `follow` works on it or tests its candidate. */
  | { type: "checkout"; path: string; target: string; follow: string | null };

const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

/** The person who has the task in hand now. */
export function workerOf(detail: TaskDetail): Member | undefined {
  const role = detail.card.state === "testing" ? "tester" : "builder";
  const here = detail.people.filter((m) => m.role === role && m.state !== "gone");
  return here.find((m) => m.task === detail.card.id) ?? here.find((m) => detail.card.people.includes(m.name));
}

export function openingOf(detail: TaskDetail, host: Pick<FactoryHost, "connected"> | undefined): Opening {
  const { card, workspace } = detail;
  const inHand = card.state === "building" || card.state === "testing";
  if (!inHand || !host?.connected || workspace.state !== "ready" || !workspace.path) return { type: "page" };
  return {
    type: "checkout",
    path: workspace.path,
    target: workspace.branch ?? card.title,
    follow: workerOf(detail)?.name ?? null,
  };
}

export type PageKind = "brief" | "candidate" | "returned" | "decision" | "done" | "away";

/** Why the task's workspace can't be stood in; `null` when it can, or when it needs none. */
export function awayBecause(
  detail: TaskDetail,
  host: Pick<FactoryHost, "connected"> | undefined,
): "host" | "unavailable" | "reclaimed" | null {
  const { state } = detail.card;
  if (state !== "building" && state !== "testing") return null;
  if (!host?.connected) return "host";
  if (detail.workspace.state === "unavailable") return "unavailable";
  return detail.workspace.state === "reclaimed" ? "reclaimed" : null;
}

export function pageOf(detail: TaskDetail, host: Pick<FactoryHost, "connected"> | undefined): PageKind {
  switch (detail.card.state) {
    case "planned":
      return "brief";
    case "needsYou":
      return "decision";
    case "done":
      return "done";
    case "review":
      return "brief";
    default:
      if (awayBecause(detail, host)) return "away";
      if (detail.card.state === "testing") return "candidate";
      return detail.card.returns > 0 && detail.candidates.length ? "returned" : "brief";
  }
}

export const currentCandidate = (detail: TaskDetail): Candidate | undefined =>
  detail.candidates.find((c) => c.letter === detail.card.candidate) ?? last(detail.candidates);

export const waitingDecision = (detail: TaskDetail, all: readonly Decision[]): Decision | undefined =>
  all.find((d) => d.task === detail.card.id && d.state === "waiting") ??
  detail.decisions.find((d) => d.state === "waiting");

/** The candidate that carries what was edited under `grant`: the first one handed over since it was given. */
export const candidateOf = (detail: TaskDetail, grant: Grant): Candidate | undefined =>
  detail.candidates.find((c) => c.atMs >= (grant.answeredMs ?? grant.askedMs));

/** The candidate handed over before `candidate`. */
export const beforeIt = (detail: TaskDetail, candidate: Candidate): Candidate | undefined =>
  detail.candidates[detail.candidates.indexOf(candidate) - 1];

/** `**` any folders, `*` and `?` inside one, `[…]` and `{a,b}`: as the factory reads a pattern. */
function globOf(pattern: string): RegExp {
  let out = "";
  let depth = 0;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (pattern.startsWith("**/", i)) [out, i] = [`${out}(?:.*/)?`, i + 2];
    else if (pattern.startsWith("**", i)) [out, i] = [`${out}.*`, i + 1];
    else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "{") [out, depth] = [`${out}(?:`, depth + 1];
    else if (c === "}" && depth > 0) [out, depth] = [`${out})`, depth - 1];
    else if (c === "," && depth > 0) out += "|";
    else if (c === "[" && pattern.includes("]", i)) {
      const end = pattern.indexOf("]", i);
      out += pattern.slice(i, end + 1).replace("[!", "[^");
      i = end;
    } else out += c.replace(/[.+^$()|\\{}\]]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** Whether `file` is what `pattern` names: a file, everything under a folder, or what a glob matches. */
export function inFolder(file: string, pattern: string): boolean {
  const plain = pattern.replace(/^\.\//, "").replace(/\/+$/, "");
  if (/[*?[{]/.test(plain)) return globOf(plain).test(file);
  return plain === "" || plain === "." || file === plain || file.startsWith(`${plain}/`);
}

/** Everything recorded about candidate `letter`, newest first, each once. */
export function proofOf(detail: TaskDetail, letter: string): Proof[] {
  const found = [
    ...detail.messages.flatMap((m) => (m.candidate === letter ? m.proof : [])),
    ...detail.checks.flatMap((c) => (c.candidate === letter ? c.proof : [])),
  ].reverse();
  return found.filter((p, i) => found.findIndex((q) => q.digest === p.digest) === i);
}

/** The picture that shows candidate `letter`, if one was recorded. */
export const pictureOf = (detail: TaskDetail, letter: string) =>
  proofOf(detail, letter).find((p) => p.kind === "screenshot" && p.available);

/**
 * How a check stands for candidate `letter`. A result of another candidate says nothing about
 * this one.
 */
export const checkState = (check: TaskCheck, letter: string | undefined): TaskCheck["state"] =>
  letter === undefined || check.candidate === null || check.candidate === letter ? check.state : "notRun";

export function tabKey(tab: TaskTab): string {
  const base = `factory.task:${tab.view}:${tab.task}`;
  if (tab.view === "changes")
    return `${base}:${tab.letter ?? ""}:${tab.against ?? ""}${tab.grant ? `:${tab.grant}` : ""}`;
  return tab.view === "proof" ? `${base}:${tab.proof?.digest ?? ""}` : base;
}
