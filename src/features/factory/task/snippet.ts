/** Where a change starts to be read: the first changed line of the file it is about. */
import type { PatchFile } from "./patch";

export interface Snippet {
  file: PatchFile;
  /** Counted from 1, in the file after the change. */
  line: number | null;
}

/** The path of a test. */
export const TEST = /(?:^|[/._-])(?:tests?|specs?|__tests__)(?:[/._-]|$)|(?:Test|Tests|Should|Spec)\.\w+$/;

export function snippetOf(files: readonly PatchFile[]): Snippet | null {
  const shown = files.filter((f) => !f.binary && f.hunks.length > 0);
  const file = shown.find((f) => !TEST.test(f.path)) ?? shown[0];
  if (!file) return null;
  const lines = file.hunks.flatMap((h) => h.lines);
  const first = lines.find((l) => l.kind !== "same") ?? lines[0];
  return { file, line: first?.after ?? first?.before ?? null };
}
