/** Which comments of a task's record stand under the lines of a change. */
import type { TaskComment, TaskDetail, TaskThreadStatus } from "@/platform/ipc";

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

const isClosed = (status: TaskThreadStatus | null) =>
  status === "resolved" || status === "wontFix" || status === "closed";

/**
 * The open threads on candidate `letter`, in the order of `files` and their lines: those written
 * while it was the current one, and on the latest candidate every one that is still open.
 */
export function changesThreads(detail: TaskDetail, letter: string, files: readonly string[]): ChangesThread[] {
  const latest = detail.candidates.at(-1)?.letter === letter;
  const isHere = ({ atMs }: TaskComment) => latest || (atMs !== null && candidateAt(detail, atMs) === letter);
  return (detail.comments ?? [])
    .flatMap((comment): ChangesThread[] => {
      const { source, path: name, line, thread } = comment;
      if (source === "jira" || name === null || line === null || isClosed(thread) || !isHere(comment)) return [];
      const path = fileNamed(name, files);
      return path === null ? [] : [{ path, line: line + 1, comment }];
    })
    .sort((a, b) => files.indexOf(a.path) - files.indexOf(b.path) || a.line - b.line);
}
