/**
 * The lines an agent changed in a document, kept as whole-line offset ranges and mapped
 * through later edits. Pure: the editor contribution and tests drive it.
 */
import { diff } from "@codemirror/merge";
import { ChangeSet, type Text } from "@codemirror/state";

/** How long written lines stay on the bright inserted-line background after the last write. */
export const FRESH_MS = 2_000;
/** Lines in view this long count as seen. */
export const SEEN_AFTER_MS = 1_000;
/** A VCS refresh may drop marks only this long after they were written (it lags behind the write). */
const PRUNE_AFTER_MS = 2_000;

export interface AgentMark {
  id: number;
  task: string;
  /** Start of the first changed line. */
  from: number;
  /** End of the last changed line; `from` for a deletion. */
  to: number;
  /** Lines were only removed here: a notch in the gutter, no line background. */
  deleted: boolean;
  /** End of the latest write in it: where the agent's caret sits. */
  caret: number;
  writtenAt: number;
  seen: boolean;
}

export interface ChangedSpan {
  from: number;
  to: number;
  deleted: boolean;
  caret: number;
}

export type MarkPhase = "fresh" | "unseen" | "seen";

let nextId = 1;

/** The whole lines of `doc` (the state after `changes`) that `changes` inserted or rewrote. */
export function changedSpans(changes: ChangeSet, doc: Text): ChangedSpan[] {
  const out: ChangedSpan[] = [];
  changes.iterChanges((fromA, toA, fromB, toB) => {
    if (toB > fromB) {
      let start = fromB;
      let end = toB;
      // "\nfoo" appended at a line's end leaves that line itself as it was.
      if (end - start > 1 && doc.sliceString(start, start + 1) === "\n") start++;
      // "foo\n" inserted at a line start ends at the start of the untouched next line.
      if (end - start > 1 && doc.sliceString(end - 1, end) === "\n") end--;
      out.push({ from: doc.lineAt(start).from, to: doc.lineAt(end).to, deleted: false, caret: toB });
    } else if (toA > fromA) {
      const line = doc.lineAt(fromB);
      out.push({ from: line.from, to: line.from, deleted: true, caret: fromB });
    }
  });
  return out;
}

/** Longer documents are not diffed against their base: too slow to do on every edit. */
const MAX_DIFF_CHARS = 2_000_000;

/** The whole lines of `doc` that differ from `base` (the file as the agent's turn found it). */
export function spansFromBase(base: string, doc: Text): ChangedSpan[] {
  const text = doc.toString();
  if (text === base || text.length + base.length > MAX_DIFF_CHARS) return [];
  const changes = ChangeSet.of(
    diff(base, text, { scanLimit: 10_000 }).map((c) => ({
      from: c.fromA,
      to: c.toA,
      insert: text.slice(c.fromB, c.toB),
    })),
    base.length,
  );
  return changedSpans(changes, doc);
}

/** One edit an agent made: the text it replaced and the text it wrote. */
export interface EditText {
  oldText: string;
  newText: string;
}

/**
 * The lines of `doc` exactly the `edits` wrote, found by their new text (the occurrence
 * nearest `near`, an offset); null while `doc` doesn't hold one yet (the file not reloaded).
 */
export function spansOfEdits(edits: readonly EditText[], doc: Text, near = 0): ChangedSpan[] | null {
  const text = doc.toString();
  const out: ChangedSpan[] = [];
  for (const edit of edits) {
    if (!edit.newText) continue;
    let at = -1;
    for (let i = text.indexOf(edit.newText); i >= 0; i = text.indexOf(edit.newText, i + 1)) {
      if (at < 0 || Math.abs(i - near) < Math.abs(at - near)) at = i;
    }
    if (at < 0) return null;
    // What changed between the edit's old and new text, placed where the new text now is.
    for (const c of diff(edit.oldText, edit.newText)) {
      if (c.toB > c.fromB) {
        const first = doc.lineAt(at + c.fromB);
        const last = doc.lineAt(at + c.toB - 1);
        out.push({ from: first.from, to: last.to, deleted: false, caret: at + c.toB });
      } else if (c.toA > c.fromA) {
        const line = doc.lineAt(at + c.fromB);
        out.push({ from: line.from, to: line.from, deleted: true, caret: at + c.fromB });
      }
    }
  }
  return mergeSpans(out);
}

/** The 0-based line of `text` where the last of `edits` begins to differ, or null when `text` lacks it. */
export function editLine(text: string, edits: readonly EditText[]): number | null {
  const edit = edits.findLast((e) => e.newText);
  if (!edit) return null;
  const at = text.indexOf(edit.newText);
  if (at < 0) return null;
  const first = diff(edit.oldText, edit.newText).find((c) => c.toB > c.fromB || c.toA > c.fromA);
  const offset = at + (first?.fromB ?? 0);
  let line = 0;
  for (let i = text.indexOf("\n"); i >= 0 && i < offset; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

/** `spans` sorted, overlapping or adjacent line spans joined. */
function mergeSpans(spans: ChangedSpan[]): ChangedSpan[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: ChangedSpan[] = [];
  for (const s of sorted) {
    const last = out.at(-1);
    if (last && !s.deleted && !last.deleted && s.from <= last.to + 1) {
      last.to = Math.max(last.to, s.to);
      last.caret = Math.max(last.caret, s.caret);
    } else if (!(last && s.deleted && s.from >= last.from && s.from <= last.to)) out.push({ ...s });
  }
  return out;
}

/** `spans` that the marks of `task` don't already cover: marking them again would flash seen lines. */
export function uncoveredSpans(
  marks: readonly AgentMark[],
  spans: readonly ChangedSpan[],
  task: string,
): ChangedSpan[] {
  return spans.filter(
    (s) =>
      !marks.some((m) =>
        m.task !== task
          ? false
          : s.deleted
            ? s.from >= m.from && s.from <= m.to
            : !m.deleted && m.from <= s.from && m.to >= s.to,
      ),
  );
}

const touches = (a: { from: number; to: number }, b: { from: number; to: number }) =>
  a.from <= b.to + 1 && b.from <= a.to + 1;

/** `marks` with `spans` written by `task` at `now`: overlapping or adjacent marks of the task merge. */
export function addSpans(marks: readonly AgentMark[], spans: readonly ChangedSpan[], task: string, now: number) {
  let out = [...marks];
  for (const span of spans) {
    if (span.deleted) {
      const inside = out.find((m) => m.task === task && !m.deleted && span.from >= m.from && span.from <= m.to);
      if (inside) {
        out = out.map((m) => (m === inside ? { ...m, caret: span.caret, writtenAt: now, seen: false } : m));
        continue;
      }
      out = out.filter((m) => !(m.deleted && m.from === span.from));
      out.push({ id: nextId++, task, ...span, writtenAt: now, seen: false });
      continue;
    }
    const merged = out.filter(
      (m) => m.task === task && (m.deleted ? m.from >= span.from && m.from <= span.to : touches(m, span)),
    );
    const from = Math.min(span.from, ...merged.filter((m) => !m.deleted).map((m) => m.from));
    const to = Math.max(span.to, ...merged.filter((m) => !m.deleted).map((m) => m.to));
    out = out.filter((m) => !merged.includes(m));
    out.push({
      id: merged.find((m) => !m.deleted)?.id ?? nextId++,
      task,
      from,
      to,
      deleted: false,
      caret: span.caret,
      writtenAt: now,
      seen: false,
    });
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** `marks` mapped through `changes` onto `doc`; marks whose lines were all deleted are dropped. */
export function mapMarks(marks: readonly AgentMark[], changes: ChangeSet, doc: Text): AgentMark[] {
  const out: AgentMark[] = [];
  for (const m of marks) {
    if (m.deleted) {
      const at = doc.lineAt(Math.min(changes.mapPos(m.from, 1), doc.length)).from;
      out.push({ ...m, from: at, to: at, caret: Math.min(changes.mapPos(m.caret, 1), doc.length) });
      continue;
    }
    const from = changes.mapPos(m.from, 1);
    const to = changes.mapPos(m.to, -1);
    if (from > to || (from === to && m.to > m.from)) continue;
    out.push({
      ...m,
      from: doc.lineAt(from).from,
      to: doc.lineAt(to).to,
      caret: Math.min(Math.max(changes.mapPos(m.caret, 1), from), doc.lineAt(to).to),
    });
  }
  return out;
}

/** What a mark shows: bright while written (`writing`, or written lately), a soft tint until seen, then only the strip. */
export function phaseOf(mark: AgentMark, now: number, writing: boolean): MarkPhase {
  if (mark.seen) return "seen";
  return writing || now - mark.writtenAt < FRESH_MS ? "fresh" : "unseen";
}

/** Marks no VCS change overlaps any more (committed or rolled back), dropped once old enough to trust that. */
export function pruneUnchanged(
  marks: readonly AgentMark[],
  hunks: readonly { from: number; to: number }[],
  now: number,
): AgentMark[] {
  const next = marks.filter(
    (m) => now - m.writtenAt < PRUNE_AFTER_MS || hunks.some((h) => h.from <= m.to && Math.max(h.to, h.from) >= m.from),
  );
  return next.length === marks.length ? (marks as AgentMark[]) : next;
}

/** Ids of unseen marks the caret (`head`) is in. */
export function marksAt(marks: readonly AgentMark[], head: number): number[] {
  return marks.filter((m) => !m.seen && head >= m.from && head <= m.to).map((m) => m.id);
}

export function markSeen(marks: readonly AgentMark[], ids: ReadonlySet<number>): AgentMark[] {
  return marks.some((m) => ids.has(m.id) && !m.seen)
    ? marks.map((m) => (ids.has(m.id) ? { ...m, seen: true } : m))
    : (marks as AgentMark[]);
}

/**
 * Marks saved for `old` re-placed on `doc` (the file reopened): exact when the text is the
 * same, otherwise by line number, clamped to the document.
 */
export function restoreMarks(marks: readonly AgentMark[], old: Text, doc: Text): AgentMark[] {
  if (old.eq(doc)) return [...marks];
  const out: AgentMark[] = [];
  for (const m of marks) {
    const fromLine = old.lineAt(Math.min(m.from, old.length)).number;
    if (fromLine > doc.lines) continue;
    const toLine = Math.min(old.lineAt(Math.min(m.to, old.length)).number, doc.lines);
    const from = doc.line(fromLine).from;
    const to = m.deleted ? from : doc.line(toLine).to;
    out.push({ ...m, from, to, caret: Math.min(Math.max(m.caret - old.line(fromLine).from + from, from), to) });
  }
  return out;
}

/** The mark written last by `task`, where its caret is drawn. */
export function latestMark(marks: readonly AgentMark[], task: string): AgentMark | null {
  let best: AgentMark | null = null;
  for (const m of marks) if (m.task === task && (!best || m.writtenAt >= best.writtenAt)) best = m;
  return best;
}
