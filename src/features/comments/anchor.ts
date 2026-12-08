/**
 * Finding a comment's words again after the text changed. A quote is found where its exact
 * words are, choosing among repeats by the text around them and the old position. When the
 * words are gone the thread is not moved: `nearest` suggests where they probably went, for
 * the user to accept (Move to new text) or not.
 */
import type { CommentTarget, TextQuote } from "./model";

/** Characters of context kept on each side of a quote. */
export const CONTEXT = 32;

export function quoteAt(text: string, start: number, end: number, context = CONTEXT): TextQuote {
  const s = Math.max(0, Math.min(start, end, text.length));
  const e = Math.min(text.length, Math.max(start, end));
  return {
    exact: text.slice(s, e),
    prefix: text.slice(Math.max(0, s - context), s),
    suffix: text.slice(e, e + context),
    start: s,
    end: e,
  };
}

export type Located =
  | { status: "found"; start: number; end: number }
  | { status: "gone"; nearest: { start: number; end: number; text: string } | null };

/** Characters two strings share at their ends (`a`'s end with `b`'s end, or starts). */
function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function occurrences(text: string, needle: string, limit = 200): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = text.indexOf(needle); i >= 0 && out.length < limit; i = text.indexOf(needle, i + 1)) out.push(i);
  return out;
}

export function locateQuote(text: string, quote: TextQuote): Located {
  if (!quote.exact) return { status: "gone", nearest: null };
  if (text.slice(quote.start, quote.end) === quote.exact) {
    // Unchanged in place; a repeat elsewhere with better context doesn't beat it.
    const before = text.slice(Math.max(0, quote.start - quote.prefix.length), quote.start);
    const after = text.slice(quote.end, quote.end + quote.suffix.length);
    if (before === quote.prefix || after === quote.suffix)
      return { status: "found", start: quote.start, end: quote.end };
  }
  const hits = occurrences(text, quote.exact);
  if (hits.length) {
    let best = hits[0]!;
    let bestScore = -Infinity;
    for (const at of hits) {
      const before = text.slice(Math.max(0, at - quote.prefix.length), at);
      const after = text.slice(at + quote.exact.length, at + quote.exact.length + quote.suffix.length);
      const context = commonSuffix(before, quote.prefix) + commonPrefix(after, quote.suffix);
      // Context counts most; the distance from the old place breaks ties.
      const score = context * 1000 - Math.abs(at - quote.start) / Math.max(1, text.length);
      if (score > bestScore) {
        bestScore = score;
        best = at;
      }
    }
    return { status: "found", start: best, end: best + quote.exact.length };
  }
  return { status: "gone", nearest: nearestTo(text, quote) };
}

/** The end of a word at or after `i` (so a suggestion doesn't stop mid-word). */
function wordEnd(text: string, i: number): number {
  let j = Math.min(i, text.length);
  while (j < text.length && /\w/.test(text[j]!)) j++;
  return j;
}

function wordStart(text: string, i: number): number {
  let j = Math.max(0, i);
  while (j > 0 && /\w/.test(text[j - 1]!)) j--;
  return j;
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);

function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

/**
 * Where the quoted words most likely are now: between their old surroundings when both are
 * still there, after the old prefix or before the old suffix, else the most similar stretch
 * of text near the old place. Null when nothing is close enough.
 */
function nearestTo(text: string, quote: TextQuote): { start: number; end: number; text: string } | null {
  const len = quote.exact.length;
  const span = (start: number, end: number) => {
    const s = wordStart(text, start);
    const e = wordEnd(text, end);
    const t = text.slice(s, e);
    return t.trim() ? { start: s, end: e, text: t } : null;
  };
  const prefixes = quote.prefix.length >= 4 ? occurrences(text, quote.prefix) : [];
  const suffixes = quote.suffix.length >= 4 ? occurrences(text, quote.suffix) : [];
  const near = (list: number[]) =>
    list.length ? list.reduce((a, b) => (Math.abs(b - quote.start) < Math.abs(a - quote.start) ? b : a)) : null;
  const p = near(prefixes.map((i) => i + quote.prefix.length));
  if (p !== null) {
    const s = suffixes.filter((i) => i >= p && i - p <= len * 3 + 40);
    if (s.length) return span(p, Math.min(...s));
  }
  if (p !== null) return span(p, p + len);
  const s = near(suffixes);
  if (s !== null) return span(Math.max(0, s - len), s);
  const want = words(quote.exact);
  if (!want.size) return null;
  let best: { start: number; end: number; score: number } | null = null;
  const from = Math.max(0, quote.start - 2000);
  const to = Math.min(text.length, quote.start + 2000);
  const step = Math.max(1, Math.floor(len / 4));
  for (let i = from; i <= Math.max(from, to - len); i += step) {
    const score = similarity(want, words(text.slice(i, i + len)));
    if (!best || score > best.score) best = { start: i, end: i + len, score };
  }
  return best && best.score >= 0.5 ? span(best.start, best.end) : null;
}

export type LocatedLines =
  | { status: "found"; start: number; end: number }
  | { status: "gone"; nearest: { start: number; end: number; text: string } | null };

/** How far from its old place a code comment's line is looked for. */
const LINE_WINDOW = 400;

/**
 * Code comments: the commented lines follow their last line's text; with repeats, the one
 * whose neighbours still match and that is closest to the old place.
 */
export function locateLines(lines: readonly string[], target: Extract<CommentTarget, { kind: "line" }>): LocatedLines {
  const height = target.end - target.start;
  const key = target.text.trim();
  const fits = (end: number) => end - height >= 0 && end < lines.length;
  if (fits(target.end) && lines[target.end]!.trim() === key) {
    return { status: "found", start: target.end - height, end: target.end };
  }
  if (key) {
    let best: { line: number; score: number } | null = null;
    const lo = Math.max(0, target.end - LINE_WINDOW);
    const hi = Math.min(lines.length - 1, target.end + LINE_WINDOW);
    for (let l = lo; l <= hi; l++) {
      if (lines[l]!.trim() !== key || !fits(l)) continue;
      const context =
        (lines[l - 1]?.trim() === target.before.trim() ? 1 : 0) +
        (lines[l + 1]?.trim() === target.after.trim() ? 1 : 0);
      const score = context * 10_000 - Math.abs(l - target.end);
      if (!best || score > best.score) best = { line: l, score };
    }
    if (best) return { status: "found", start: best.line - height, end: best.line };
  }
  if (!lines.length) return { status: "gone", nearest: null };
  // The neighbours are still there: the line between them was rewritten.
  for (let l = Math.max(1, target.end - LINE_WINDOW); l < Math.min(lines.length - 1, target.end + LINE_WINDOW); l++) {
    if (
      target.before.trim() &&
      lines[l - 1]!.trim() === target.before.trim() &&
      lines[l + 1]?.trim() === target.after.trim()
    )
      return { status: "gone", nearest: { start: Math.max(0, l - height), end: l, text: lines[l]! } };
  }
  const l = Math.min(Math.max(0, target.end), lines.length - 1);
  return { status: "gone", nearest: { start: Math.max(0, l - height), end: l, text: lines[l]! } };
}

/** A code target for lines `start`–`end` of `lines`. */
export function lineTarget(
  lines: readonly string[],
  start: number,
  end: number,
): Extract<CommentTarget, { kind: "line" }> {
  const s = Math.max(0, Math.min(start, end));
  const e = Math.min(lines.length - 1, Math.max(start, end));
  return {
    kind: "line",
    start: s,
    end: e,
    text: lines[e] ?? "",
    before: lines[e - 1] ?? "",
    after: lines[e + 1] ?? "",
  };
}

// ---------------------------------------------------------------------------
// Rendered documents: text offsets ↔ DOM ranges

export interface TextIndex {
  text: string;
  nodes: { node: Text; start: number }[];
}

/** The text of `root` (its text nodes in order) with each node's offset. */
export function indexText(root: Node): TextIndex {
  const nodes: TextIndex["nodes"] = [];
  let text = "";
  const doc = root.ownerDocument ?? document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data) continue;
    nodes.push({ node: t, start: text.length });
    text += t.data;
  }
  return { text, nodes };
}

function nodeAt(index: TextIndex, offset: number, preferNext: boolean): { node: Text; offset: number } | null {
  const { nodes } = index;
  if (!nodes.length) return null;
  let lo = 0;
  let hi = nodes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (nodes[mid]!.start <= offset) lo = mid;
    else hi = mid - 1;
  }
  let i = lo;
  // At a boundary between two nodes, a range start belongs to the next one.
  if (preferNext && i + 1 < nodes.length && nodes[i + 1]!.start === offset) i++;
  const n = nodes[i]!;
  return { node: n.node, offset: Math.min(Math.max(0, offset - n.start), n.node.data.length) };
}

export function rangeAt(index: TextIndex, start: number, end: number): Range | null {
  const a = nodeAt(index, start, true);
  const b = nodeAt(index, end, false);
  if (!a || !b) return null;
  const range = (a.node.ownerDocument ?? document).createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}

/** The text offset of a DOM position inside the indexed `root`; null outside it. */
export function offsetOf(index: TextIndex, root: Node, container: Node, offset: number): number | null {
  if (container !== root && !root.contains(container)) return null;
  if (container.nodeType === Node.TEXT_NODE) {
    const n = index.nodes.find((x) => x.node === container);
    if (n) return n.start + offset;
  }
  // An element position: the length of the text before it.
  const range = (root.ownerDocument ?? document).createRange();
  range.setStart(root, 0);
  range.setEnd(container, offset);
  return range.toString().length;
}

/** Text offsets of a DOM range inside the indexed `root`. */
export function offsetsOf(index: TextIndex, root: Node, range: Range): { start: number; end: number } | null {
  const start = offsetOf(index, root, range.startContainer, range.startOffset);
  const end = offsetOf(index, root, range.endContainer, range.endOffset);
  return start === null || end === null ? null : { start: Math.min(start, end), end: Math.max(start, end) };
}
