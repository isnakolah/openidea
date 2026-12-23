/** Which comments of a task's record stand under the lines of a change. */
import type { Role, TaskComment, TaskDetail, TaskThreadStatus } from "@/platform/ipc";

export interface ChangesThread {
  /** As the change names the file. */
  path: string;
  /** 1-based, in the file after the change. */
  line: number;
  comment: TaskComment;
}

/** The changed file that `name` means: its path, or the end of one path only. */
export function fileNamed(name: string, files: readonly string[]): string | null {
  const wanted = name.replace(/\\/g, "/").replace(/^\.?\/+/, "");
  if (files.includes(wanted)) return wanted;
  const ends = files.filter((f) => f.endsWith(`/${wanted}`) || wanted.endsWith(`/${f}`));
  return ends.length === 1 ? ends[0]! : null;
}

/** The candidate that was there when something was said. */
const candidateAt = (detail: TaskDetail, ms: number): string | undefined =>
  detail.candidates.findLast((c) => c.atMs <= ms)?.letter;

export const isClosed = (status: TaskThreadStatus | null) =>
  status === "resolved" || status === "wontFix" || status === "closed";

/**
 * The threads on candidate `letter`, in the order of `files` and their lines: those written while it
 * was the current one, and on the latest candidate every one. The open ones alone, and those that
 * `closedToo` says.
 */
export function changesThreads(
  detail: TaskDetail,
  letter: string,
  files: readonly string[],
  closedToo: (comment: TaskComment) => boolean = () => false,
): ChangesThread[] {
  const latest = detail.candidates.at(-1)?.letter === letter;
  const isHere = ({ atMs }: TaskComment) => latest || (atMs !== null && candidateAt(detail, atMs) === letter);
  return (detail.comments ?? [])
    .flatMap((comment): ChangesThread[] => {
      const { source, path: name, line, thread } = comment;
      if (source === "jira" || name === null || line === null || !isHere(comment)) return [];
      if (isClosed(thread) && !closedToo(comment)) return [];
      const path = fileNamed(name, files);
      return path === null ? [] : [{ path, line: line + 1, comment }];
    })
    .sort((a, b) => files.indexOf(a.path) - files.indexOf(b.path) || a.line - b.line);
}

/**
 * The answers of a thread as they are read: what a person wrote and the team's first answer to it
 * stand by themselves; what the agents then told each other is one part, to unfold.
 */
export function talkOf<T extends { role?: Role | null }>(replies: readonly T[]): (T | T[])[] {
  const out: (T | T[])[] = [];
  let answered = false;
  for (const reply of replies) {
    const last = out.at(-1);
    if (!reply.role || !answered) out.push(reply);
    else if (Array.isArray(last)) last.push(reply);
    else out.push([reply]);
    answered = !!reply.role;
  }
  return out;
}
