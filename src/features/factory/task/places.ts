/** Where a task is: the checkout to stand in and the page to show, by its state. */
import type { Candidate, Decision, Grant, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import type { TaskSubView } from "./taskViews";

export const TASK_KIND = "factory.task";

/** The page of a ticket that has no card: neither the team works on it nor does the board show it. */
export const TICKET_KIND = "factory.ticket";

export interface TicketTab {
  key: string;
}

/** What the task's tab shows: its overview (`place`), one of its views, or a page opened from it. */
export type TaskView = "place" | "links" | "proof" | TaskSubView;

/** Data of a `factory.task` tab: plain JSON, kept with the editor's session. */
export interface TaskTab {
  task: number;
  view: TaskView;
  /** The evidence shown by `proof`. */
  proof?: Proof;
}

/** What a task's tab holds. Its Live view of earlier versions is gone: a tab saved on it shows the overview. */
export function tabOf({ data }: Pick<EditorInput, "data">): TaskTab {
  const tab = data as TaskTab;
  return (tab.view as string) === "live" ? { ...tab, view: "place" } : tab;
}

const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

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

/** A task has one tab, whatever it shows; evidence of no task has its own. */
export const tabKey = ({ task, proof }: TaskTab): string =>
  task ? `${TASK_KIND}:${task}` : `${TASK_KIND}:proof:${proof?.digest ?? ""}`;

export const taskInput = (tab: TaskTab): EditorInput => ({ kind: TASK_KIND, key: tabKey(tab), data: tab });

export function ticketInput(key: string): EditorInput {
  const data: TicketTab = { key };
  return { kind: TICKET_KIND, key: `${TICKET_KIND}:${key}`, data };
}
