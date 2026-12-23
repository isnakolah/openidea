/** The lines of a change worth a glance: the first change of the file it is about. */
import type { PatchFile, PatchLine } from "./patch";

export interface Snippet {
  file: PatchFile;
  lines: PatchLine[];
  /** Counted from 1, in the file after the change. */
  line: number | null;
}

/** So many lines say what was done; the rest is in the changes. */
const MOST = 6;
/** The path of a test. */
export const TEST = /(?:^|[/._-])(?:tests?|specs?|__tests__)(?:[/._-]|$)|(?:Test|Tests|Should|Spec)\.\w+$/;

/** How far a line of a snippet stays indented, in characters. */
const STEP = { " ": 4, "\t": 1 };

/** Lines from deep inside a file start near its edge: what they all have in front goes, but for one step. */
function outdented(lines: readonly PatchLine[]): PatchLine[] {
  const fronts = lines.filter((l) => l.text.trim()).map((l) => /^(?: *|\t*)/.exec(l.text)![0]);
  const shared = fronts.reduce((a, b) => (b.startsWith(a) ? a : a.startsWith(b) ? b : ""), fronts[0] ?? "");
  const more = shared.length - (shared.startsWith("\t") ? STEP["\t"] : STEP[" "]);
  return more > 0 ? lines.map((l) => ({ ...l, text: l.text.slice(more) })) : [...lines];
}

export function snippetOf(files: readonly PatchFile[]): Snippet | null {
  const shown = files.filter((f) => !f.binary && f.hunks.length > 0);
  const file = shown.find((f) => !TEST.test(f.path)) ?? shown[0];
  if (!file) return null;
  const { lines } = file.hunks.find((h) => h.lines.some((l) => l.kind !== "same")) ?? file.hunks[0]!;
  const first = lines.findIndex((l) => l.kind !== "same");
  // One line before the change, and one after when there is room.
  const from = Math.max(0, first - 1);
  let to = from + 1;
  while (to < lines.length && to - from < MOST && !(lines[to - 1]!.kind === "same" && to - 1 > first)) to++;
  const part = lines.slice(from, to);
  const at = part.find((l) => l.kind !== "same") ?? part[0];
  return { file, lines: outdented(part), line: at?.after ?? at?.before ?? null };
}
