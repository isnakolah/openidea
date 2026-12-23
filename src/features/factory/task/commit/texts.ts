/** Both sides of a file that is in no commit, from the patch in which the host has masked every secret. */
import type { PatchFile } from "../patch";

/** What the host puts in the place of a secret. */
const MASK = "••••••••";
/** Stands for a line that the patch leaves out, so that the lines after it keep their numbers. */
const GAP = "…";

const lines = (file: PatchFile) => file.hunks.flatMap((h) => h.lines);

/** Whether the file as it was before may be read to fill what the patch leaves out. */
export const mayReadBefore = (file: PatchFile): boolean =>
  file.state === "changed" && !file.binary && file.hunks.length > 0 && !lines(file).some((l) => l.text.includes(MASK));

/** `before` in lines, when it is the text that the patch was made from. */
function linesBefore(file: PatchFile, before: string | null): string[] | null {
  if (before === null) return null;
  const all = before.split(/\r?\n/);
  return lines(file).every((l) => l.before === null || all[l.before - 1] === l.text) ? all : null;
}

export interface Texts {
  left: string;
  right: string;
}

/** The two texts. Without `before`, or when it is another text, what the patch leaves out shows as "…". */
export function textsOf(file: PatchFile, before: string | null = null): Texts {
  const known = linesBefore(file, before);
  const left: string[] = [];
  const right: string[] = [];
  /** The first line, from 0, of the text before that is not written yet. */
  let at = 0;
  const same = (count: number) => {
    const gap = known ? known.slice(at, at + count) : Array.from({ length: count }, () => GAP);
    left.push(...gap);
    right.push(...gap);
    at += count;
  };
  for (const hunk of file.hunks) {
    same(hunk.skipped);
    for (const line of hunk.lines) {
      if (line.kind !== "added") {
        left.push(line.text);
        at++;
      }
      if (line.kind !== "removed") right.push(line.text);
    }
  }
  if (known) same(known.length - at);
  return { left: left.join("\n"), right: right.join("\n") };
}
