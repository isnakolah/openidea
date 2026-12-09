/**
 * Where an Azure DevOps thread goes in a document. Threads are anchored to lines of the pull
 * request's latest push; the document may have changed since (local edits, new commits), so
 * those lines are carried through the diff of the pushed text and the document.
 */
import type { AdoThread, LineHunk } from "@/platform/ipc";

/**
 * The document line of 0-based `line` of the old text, across `hunks` (old → document). A line
 * inside a changed hunk goes to the hunk's last remaining line (its start when all were deleted).
 */
export function mapOldLine(hunks: readonly LineHunk[], line: number): number {
  let delta = 0;
  for (const h of [...hunks].sort((a, b) => a.oldStart - b.oldStart)) {
    if (line < h.oldStart) break;
    if (line < h.oldStart + h.oldLines)
      return h.lines > 0 ? h.start + Math.min(line - h.oldStart, h.lines - 1) : h.start;
    delta += h.lines - h.oldLines;
  }
  return line + delta;
}

/** The pushed line a thread is shown under (the last line it covers), or null for a thread elsewhere. */
export function threadLine(thread: AdoThread, side: "right" | "left" = "right"): number | null {
  const range = thread.anchor?.[side];
  return range ? range.endLine : null;
}

/** The repository-relative path of `path` under `root`, or null outside it. */
export function relativeTo(root: string | null, path: string): string | null {
  if (!root) return null;
  const r = root.replace(/\/+$/, "");
  return path.startsWith(`${r}/`) ? path.slice(r.length + 1) : null;
}

/**
 * The threads of file `rel` with their document lines; `hunks` maps the pushed text onto the
 * document (empty when they are the same). Threads on deleted lines only (left side) are left out.
 */
export function placeThreads(
  threads: readonly AdoThread[],
  rel: string,
  hunks: readonly LineHunk[],
  lineCount: number,
): Array<{ thread: AdoThread; line: number }> {
  const out: Array<{ thread: AdoThread; line: number }> = [];
  for (const thread of threads) {
    if (thread.system || thread.anchor?.path !== rel) continue;
    const at = threadLine(thread);
    if (at === null) continue;
    out.push({ thread, line: Math.max(0, Math.min(mapOldLine(hunks, at), lineCount - 1)) });
  }
  return out.sort((a, b) => a.line - b.line || a.thread.id - b.thread.id);
}
