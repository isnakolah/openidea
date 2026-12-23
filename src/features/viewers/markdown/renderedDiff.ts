/**
 * Rendered Markdown diff: the two versions' top-level blocks (as the preview renders them), each
 * shown once — kept, added, or removed. What changed is what the text diff says changed
 * (`DiffLines`), so both count the same differences and ignore the same whitespace.
 */
import type { DiffLines } from "@/features/vcs/diffViewerProviders";
import { tx } from "@/platform/i18n";
import { createMarkdownMarkupRenderer, parseMarkdownBlocks, renderMarkdown, type MarkdownBlock } from "./render";

type BlockChange = "same" | "added" | "removed";

/** Lines of one side, 0-based, the end exclusive. */
interface Lines {
  line: number;
  endLine: number;
}

/** What a block, a list item or a table row is in the diff. */
interface Compared {
  change: BlockChange;
  /** The first and last difference it holds (indexes of the text diff's); none for a kept one. */
  differences: readonly [first: number, last: number] | null;
}

export interface DiffBlock extends Compared, Lines {
  /** Unsanitized HTML of the block. */
  html: string;
  /** Source of the block, from the side it is shown from. */
  source: string;
}

/** Whether a range of changed lines, or the place other lines go to, is in the block. */
const holds = ([from, to]: readonly [number, number], { line, endLine }: Lines) =>
  from === to ? line < from && from < endLine : from < endLine && line < to;

interface ComparedPart<T> extends Compared {
  of: T;
}

/** The differences that the lines of `side` belong to. */
function differencesOf(lines: Lines, side: keyof DiffLines, changes: readonly DiffLines[]): Compared["differences"] {
  const ranges = changes.map((c) => c[side]);
  const within = (test: (range: readonly [number, number]) => boolean) => {
    const first = ranges.findIndex(test);
    return first < 0 ? null : ([first, ranges.findLastIndex(test)] as const);
  };
  const near = within((r) => holds(r, lines)) ?? within(([from, to]) => from <= lines.endLine && lines.line <= to);
  if (near) return near;
  // Its own lines are the same, but they read differently now: a fence opened further up, for example.
  const before = Math.max(
    0,
    ranges.findLastIndex(([from]) => from <= lines.line),
  );
  return changes.length ? [before, before] : null;
}

/**
 * `a` and `b` in reading order: kept ones once, from `b`; of a difference what was removed before
 * what was added.
 */
function compare<T extends Lines>(
  a: readonly T[],
  b: readonly T[],
  changes: readonly DiffLines[],
  isSame: (a: T, b: T) => boolean = () => true,
): ComparedPart<T>[] {
  const starts = new Map(a.map((part, i) => [part.line, i]));
  const kept = new Map<number, number>();
  b.forEach((part, j) => {
    if (changes.some((c) => holds(c.right, part))) return;
    const before = changes.findLast((c) => c.right[1] <= part.line);
    const shift = before ? before.left[1] - before.right[1] : 0;
    const i = starts.get(part.line + shift);
    if (i !== undefined && a[i]!.endLine === part.endLine + shift && isSame(a[i]!, part)) kept.set(j, i);
  });
  const out: ComparedPart<T>[] = [];
  let i = 0;
  let j = 0;
  const flush = (endA: number, endB: number) => {
    const changed = [
      ...a.slice(i, endA).map((of) => ({ change: "removed" as const, of, side: "left" as const })),
      ...b.slice(j, endB).map((of) => ({ change: "added" as const, of, side: "right" as const })),
    ].map(({ side, ...part }) => ({ ...part, differences: differencesOf(part.of, side, changes) }));
    out.push(...changed.sort((x, y) => (x.differences?.[0] ?? 0) - (y.differences?.[0] ?? 0)));
    [i, j] = [endA, endB];
  };
  for (const [endB, endA] of kept) {
    flush(endA, endB);
    out.push({ change: "same", differences: null, of: b[endB]! });
    [i, j] = [endA + 1, endB + 1];
  }
  flush(a.length, b.length);
  return out;
}

const sourceOf = (lines: readonly string[], block: Lines) =>
  lines.slice(block.line, block.endLine).join("\n").replace(/\s+$/, "");

/** The footnotes stand after the last line, wherever they are written: only their text says what changed. */
const sameFootnotes = (a: MarkdownBlock, b: MarkdownBlock) => a.html === b.html || !b.html.includes("doc-endnotes");

/** The blocks of `before` and `after` in reading order, each marked kept, added or removed. */
export function diffMarkdownBlocks(before: string, after: string, changes: readonly DiffLines[]): DiffBlock[] {
  const linesA = before.split("\n");
  const linesB = after.split("\n");
  return compare(parseMarkdownBlocks(before), parseMarkdownBlocks(after), changes, sameFootnotes).map(
    ({ change, differences, of }) => ({
      change,
      differences,
      ...of,
      source: sourceOf(change === "removed" ? linesA : linesB, of),
    }),
  );
}

/**
 * Sanitized HTML of each block, as the preview sanitizes it. A block whose markup carries into
 * the next (an unclosed tag) is rendered from its own source instead.
 */
function sanitizeDiffBlocks(blocks: readonly DiffBlock[]): string[] {
  const markup = createMarkdownMarkupRenderer()(
    blocks.map((block, i) => ({ line: i, endLine: i + 1, html: block.html })),
  );
  if (typeof markup !== "string") return markup.map((block) => block.html);
  return blocks.map((block) => renderMarkdown(block.source));
}

// Lists and tables: the changed items and rows are marked, not the whole block twice

interface Part extends Lines {
  element: Element;
}

const template = (html: string) => {
  const el = document.createElement("template");
  el.innerHTML = html;
  return el.content;
};

const OFFSET = "data-markdown-line-offset";

/** The items of a list, or the rows of a table, with their lines; null for any other block. */
function partsOf(html: string, block: DiffBlock): { root: Element; parts: Part[] } | null {
  const root = template(html).firstElementChild;
  if (!root || root.nextElementSibling) return null;
  if (root.matches("table")) {
    const [head, ...rows] = root.querySelectorAll("tr");
    // The header's line, the line under it, then a line for each row.
    if (!head || rows.length !== block.endLine - block.line - 2) return null;
    const at = (element: Element, line: number) => ({ element, line, endLine: line + 1 });
    return { root, parts: [at(head, block.line), ...rows.map((r, i) => at(r, block.line + 2 + i))] };
  }
  if (!root.matches("ul, ol")) return null;
  const items = [...root.children];
  const starts = items.map((item) => item.getAttribute(OFFSET));
  if (!items.length || starts.includes(null)) return null;
  const lines = block.source.split("\n");
  const parts = items.map((element, i) => {
    const from = Number(starts[i]);
    let to = i + 1 < items.length ? Number(starts[i + 1]) : lines.length;
    while (to > from + 1 && !lines[to - 1]!.trim()) to--;
    return { element, line: block.line + from, endLine: block.line + to };
  });
  return { root, parts };
}

const inHead = (row: Element) => row.parentElement?.tagName === "THEAD";

/** Marks an element as (part of) a difference, for the styles, the reader and the navigation. */
export type Mark = (element: Element, compared: Compared, lines: Lines) => void;

/**
 * The changed list or table once, with its changed items or rows marked by `mark`; null when the two
 * are not one list or table that was edited.
 */
function mergeParts(
  [removed, removedHtml]: readonly [DiffBlock, string],
  [added, addedHtml]: readonly [DiffBlock, string],
  changes: readonly DiffLines[],
  mark: Mark,
): string | null {
  const a = partsOf(removedHtml, removed);
  const b = a && partsOf(addedHtml, added);
  if (!a || !b || a.root.tagName !== b.root.tagName) return null;
  const compared = compare(a.parts, b.parts, changes);
  // Nothing in common, or another table: the two read better one after the other.
  if (!compared.some((c) => c.change === "same")) return null;
  if (a.root.matches("table") && compared[0]!.change !== "same") return null;
  if (a.root.matches("ol")) {
    for (const { root, parts } of [a, b])
      parts.forEach((p, i) => p.element.setAttribute("value", String(Number(root.getAttribute("start") ?? 1) + i)));
  }
  let last: Element | null = null;
  for (const { change, differences, of } of compared) {
    const { element } = of;
    if (change === "removed") {
      const first = b.parts.find((p) => !inHead(p.element))?.element;
      if (last && !inHead(last)) last.after(element);
      else if (first) first.before(element);
      else (b.root.querySelector("tbody") ?? b.root).append(element);
    }
    if (change !== "same") mark(element, { change, differences }, of);
    last = element;
  }
  return b.root.outerHTML;
}

// Unchanged blocks between the changes

/** As the text diff folds: lines kept beside a change, and the fewest lines worth a fold. */
const MARGIN = 3;
const MIN_FOLD = 6;
/** A longer block beside a change is no context: a table of a hundred rows folds too. */
const LONG_BLOCK = 12;

/** A row of the document, in lines of the changed side. */
export interface FoldRow extends Lines {
  /** A change, or something that a comment is about: always shown. */
  open: boolean;
}

/**
 * The rows that fold away, as `[first, end)` indexes with the number of lines from the first of them
 * to what follows. `lines`: how many the document has.
 */
export function unchangedFolds(rows: readonly FoldRow[], lines: number): { from: number; to: number; lines: number }[] {
  const folds: { from: number; to: number; lines: number }[] = [];
  let start = 0;
  while (start < rows.length) {
    if (rows[start]!.open) {
      start++;
      continue;
    }
    let end = start;
    while (end < rows.length && !rows[end]!.open) end++;
    const isContext = (row: FoldRow, near: boolean) => near && row.endLine - row.line <= LONG_BLOCK;
    let from = start;
    let to = end;
    if (start > 0) {
      const edge = rows[start - 1]!.endLine + MARGIN;
      while (from < to && isContext(rows[from]!, rows[from]!.line < edge)) from++;
    }
    if (end < rows.length) {
      const edge = rows[end]!.line - MARGIN;
      while (to > from && isContext(rows[to - 1]!, rows[to - 1]!.endLine > edge)) to--;
    }
    if (from < to) {
      const until = to < rows.length ? rows[to]!.line : Math.max(lines, rows[to - 1]!.endLine);
      const count = until - rows[from]!.line;
      if (count >= MIN_FOLD) folds.push({ from, to, lines: count });
    }
    start = end;
  }
  return folds;
}

// The rows of the document

/** A block of the document, or a list or table with changed parts, or a change that nothing shows. */
export interface DiffRow extends Lines {
  key: string;
  change: BlockChange | "parts" | "unseen";
  differences: Compared["differences"];
  /** The side that its lines and its HTML are from. */
  side: keyof DiffLines;
  /** Sanitized; of an unseen change the words that say so. */
  html: string;
}

/** The document that shows both versions, in reading order. */
export function diffRows(before: string, after: string, changes: readonly DiffLines[], mark: Mark): DiffRow[] {
  const blocks = diffMarkdownBlocks(before, after, changes);
  const clean = sanitizeDiffBlocks(blocks);
  const rows: DiffRow[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const next = blocks[i + 1];
    const { change, line, endLine, differences } = block;
    // A link's address or a comment: nothing of it is in the document.
    if (!clean[i]!.trim()) continue;
    if (change === "removed" && next?.change === "added" && next.differences?.[0] === differences?.[0]) {
      const html = mergeParts([block, clean[i]!], [next, clean[i + 1]!], changes, mark);
      if (html !== null) {
        const { line, endLine, differences } = next;
        rows.push({ key: `parts:${line}`, change: "parts", differences, side: "right", line, endLine, html });
        i++;
        continue;
      }
    }
    const side = change === "removed" ? "left" : "right";
    rows.push({ key: `${side}:${line}`, change, differences, side, line, endLine, html: clean[i]! });
  }
  changes.forEach(({ right: [from, to] }, k) => {
    if (rows.some(({ differences: d }) => d && d[0] <= k && k <= d[1])) return;
    const after = rows.findIndex((r) => (r.differences ? r.differences[0] > k : r.side === "right" && r.line >= from));
    rows.splice(after < 0 ? rows.length : after, 0, {
      key: `unseen:${k}`,
      change: "unseen",
      differences: [k, k],
      side: "right",
      line: from,
      endLine: to,
      html: tx("A change that only the text diff shows"),
    });
  });
  return rows;
}

/** The folds of `rows`; `isKept`: something stands under the row, so it stays. */
export function foldRows(
  rows: readonly DiffRow[],
  changes: readonly DiffLines[],
  isKept: (row: DiffRow) => boolean,
  lines: number,
) {
  // What was removed stands where its lines are not.
  const seen = rows.map((row): FoldRow => {
    const place = row.side === "left" && row.differences ? changes[row.differences[0]]!.right[0] : null;
    return { line: place ?? row.line, endLine: place ?? row.endLine, open: row.change !== "same" || isKept(row) };
  });
  return unchangedFolds(seen, lines);
}
