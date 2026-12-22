/**
 * The file of a step as a page to read: its text, the lines the step wrote, the ones it took away
 * where they stood, and where its last edit is.
 */
import { Chunk } from "@codemirror/merge";
import { Text } from "@codemirror/state";
import { editTexts, toolRunning, toolTarget } from "../follow/model";
import { spansOfEdits, type EditText } from "../follow/ranges";
import { readFile, stepEdits, stepTextIn } from "../follow/snapshots";
import { removesOnly, type Step } from "../follow/steps";

/** Whole lines, 0-based, the last one included. */
export interface Lines {
  from: number;
  to: number;
}

export interface RemovedLines {
  /** The line of the text they stood before; one past the last line at its end. */
  at: number;
  /** The number (0-based) the first of them had. */
  from: number;
  lines: readonly string[];
}

export interface CodePage {
  path: string;
  text: string;
  added: readonly Lines[];
  removed: readonly RemovedLines[];
  /** The step's last edit; without one, where its call looks. */
  last: Lines | null;
  /**
   * What `text` is when it isn't the file now: as the step left it (`then`), only the lines the step
   * wrote (`part`), a file it deleted, as it was (`deleted`), or one it has not saved yet (`unsaved`).
   */
  state: "now" | "then" | "part" | "deleted" | "unsaved";
}

/** Longer texts are shown without comparing them: too slow to do as a file is written. */
const MAX_COMPARED = 2_000_000;

const NEWLINE = /\r\n?/g;
const plain = (text: string) => text.replace(NEWLINE, "\n");
const docOf = (text: string) => Text.of(text.split("\n"));
const lineOf = (doc: Text, at: number) => doc.lineAt(Math.min(at, doc.length)).number - 1;

/** The lines that differ between `before` (null: there was no file) and `after`, both with `\n` only. */
export function changedLines(before: string | null, after: string): Pick<CodePage, "added" | "removed"> {
  const doc = docOf(after);
  if (before === null || before === "") {
    const last = doc.lines - (after.endsWith("\n") ? 2 : 1);
    return { added: after ? [{ from: 0, to: last }] : [], removed: [] };
  }
  if (before === after || before.length + after.length > MAX_COMPARED) return { added: [], removed: [] };
  const old = docOf(before);
  const added: Lines[] = [];
  const removed: RemovedLines[] = [];
  for (const chunk of Chunk.build(old, doc, { scanLimit: 5_000 })) {
    let gone = chunk.toA > chunk.fromA ? old.sliceString(chunk.fromA, chunk.endA).split("\n") : [];
    let written = after && chunk.toB > chunk.fromB ? doc.sliceString(chunk.fromB, chunk.endB).split("\n") : [];
    // The last line without its newline differs only in that.
    let same = 0;
    while (same < gone.length && same < written.length && gone[same] === written[same]) same++;
    gone = gone.slice(same);
    written = written.slice(same);
    const at = (chunk.fromB > doc.length ? doc.lines : lineOf(doc, chunk.fromB)) + same;
    if (gone.length) removed.push({ at, from: lineOf(old, chunk.fromA) + same, lines: gone });
    if (written.length) added.push({ from: at, to: at + written.length - 1 });
  }
  return { added, removed };
}

const plainEdits = (edits: readonly EditText[]): EditText[] =>
  edits.map((e) => ({ oldText: plain(e.oldText), newText: plain(e.newText) }));

/** Where the latest call of `step` that wrote something did, while its text is still in `doc`. */
function lastEdit(step: Step, doc: Text): Lines | null {
  for (const call of [...step.calls].reverse()) {
    const spans = spansOfEdits(plainEdits(editTexts(call, step.path!)), doc);
    if (spans?.length) return { from: lineOf(doc, spans[0]!.from), to: lineOf(doc, spans.at(-1)!.to) };
  }
  return null;
}

/** Where the page opens when no edit can be found in it: its first change, else where the call looks. */
function firstPlace(step: Step, lines: number, { added, removed }: Pick<CodePage, "added" | "removed">): Lines | null {
  const cut = removed[0] && Math.min(removed[0].at, lines - 1);
  if (added[0] && (cut === undefined || added[0].from <= cut)) return added[0];
  if (cut !== undefined) return { from: cut, to: cut };
  const line = toolTarget(step.calls.at(-1)!)?.line ?? null;
  return line === null || line >= lines ? null : { from: line, to: line };
}

function page(step: Step, text: string, changes: Pick<CodePage, "added" | "removed">, state: CodePage["state"]) {
  const doc = docOf(text);
  const last = lastEdit(step, doc) ?? firstPlace(step, doc.lines, changes);
  return { path: step.path!, text, ...changes, last, state };
}

/** A file that is gone, as it was. */
function deletedPage(step: Step): CodePage | null {
  const text = plain(step.calls.flatMap((c) => c.diffs.map((d) => d.oldText ?? "")).find(Boolean) ?? "");
  if (!text) return null;
  return {
    path: step.path!,
    text: text.replace(/\n$/, ""),
    added: [],
    removed: [],
    last: { from: 0, to: 0 },
    state: "deleted",
  };
}

/** The page of `step`, whose file reads `raw` now (null: there is none); null when nothing is left to show. */
export function codePage(task: string, step: Step, raw: string | null): CodePage | null {
  const running = step.calls.some(toolRunning);
  if (removesOnly(step) && !running) return deletedPage(step);
  const now = raw === null ? null : plain(raw);
  const known = step.calls.some((c) => c.status === "completed") ? stepTextIn(task, step, raw) : null;
  if (known && !(known.live === false && (known.part || (running && now !== null)))) {
    const after = plain(known.after);
    const before = known.before === null ? null : plain(known.before);
    return page(step, after, changedLines(before, after), known.live ? "now" : "then");
  }
  if (now !== null) {
    // What it wrote is still there, among what came since: those lines are lit where they are now.
    const doc = docOf(now);
    const spans = spansOfEdits(plainEdits(stepEdits(step)), doc) ?? [];
    const added = spans.filter((s) => !s.deleted).map((s) => ({ from: lineOf(doc, s.from), to: lineOf(doc, s.to) }));
    if (added.length || !known) return page(step, now, { added, removed: [] }, "now");
  }
  if (known) {
    const after = plain(known.after);
    const before = known.before === null ? null : plain(known.before);
    return page(step, after, changedLines(before, after), "part");
  }
  // Being created: what the call is about to write.
  const text = step.calls.flatMap((c) => editTexts(c, step.path!)).at(-1)?.newText;
  return text ? page(step, plain(text), changedLines(null, plain(text)), "unsaved") : null;
}

export const readCodePage = async (task: string, step: Step): Promise<CodePage | null> =>
  codePage(task, step, await readFile(step.path!));

export const samePage = (a: CodePage | null, b: CodePage | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.text === b.text &&
    a.state === b.state &&
    a.path === b.path &&
    JSON.stringify([a.added, a.removed, a.last]) === JSON.stringify([b.added, b.removed, b.last]));
