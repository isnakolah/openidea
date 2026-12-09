/**
 * Rendered Markdown diff: the two versions' top-level blocks (as the preview renders them)
 * compared by their source, each shown once — kept, added, or removed.
 */
import { createMarkdownMarkupRenderer, parseMarkdownBlocks, renderMarkdown, type MarkdownBlock } from "./render";

export type BlockChange = "same" | "added" | "removed";

export interface DiffBlock {
  change: BlockChange;
  /** Source of the block, from the side it is shown from. */
  source: string;
  /** 0-based first line on that side. */
  line: number;
  /** Unsanitized HTML of the block. */
  html: string;
}

/** Past this many block pairs, the comparison stops looking for common blocks in the middle. */
const MAX_CELLS = 4_000_000;

/**
 * The block edit script turning `a` into `b` (longest common subsequence by key), removed
 * blocks before the added ones that replace them.
 */
export function diffBlockKeys(
  a: readonly string[],
  b: readonly string[],
): Array<{ change: BlockChange; index: number }> {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: Array<{ change: BlockChange; index: number }> = [];
  for (let i = 0; i < start; i++) out.push({ change: "same", index: i });
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) {
    for (let i = start; i < endA; i++) out.push({ change: "removed", index: i });
    for (let j = start; j < endB; j++) out.push({ change: "added", index: j });
  } else {
    // lengths[i][j]: the common blocks of a[start + i..endA] and b[start + j..endB].
    const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lengths[i]![j] =
          a[start + i] === b[start + j]
            ? lengths[i + 1]![j + 1]! + 1
            : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) {
        out.push({ change: "same", index: start + j });
        i++;
        j++;
      } else if (j >= m || (i < n && lengths[i + 1]![j]! >= lengths[i]![j + 1]!)) {
        out.push({ change: "removed", index: start + i++ });
      } else {
        out.push({ change: "added", index: start + j++ });
      }
    }
  }
  for (let j = endB; j < b.length; j++) out.push({ change: "same", index: j });
  return out;
}

const sourceOf = (lines: readonly string[], block: MarkdownBlock) =>
  lines.slice(block.line, block.endLine).join("\n").replace(/\s+$/, "");

/** The blocks of `before` and `after` in reading order, each marked kept, added or removed. */
export function diffMarkdownBlocks(before: string, after: string): DiffBlock[] {
  const linesA = before.split("\n");
  const linesB = after.split("\n");
  const blocksA = parseMarkdownBlocks(before);
  const blocksB = parseMarkdownBlocks(after);
  const keysA = blocksA.map((block) => sourceOf(linesA, block));
  const keysB = blocksB.map((block) => sourceOf(linesB, block));
  return diffBlockKeys(keysA, keysB).map(({ change, index }) => {
    const removed = change === "removed";
    const block = (removed ? blocksA : blocksB)[index]!;
    return { change, source: (removed ? keysA : keysB)[index]!, line: block.line, html: block.html };
  });
}

/**
 * Sanitized HTML of each block, as the preview sanitizes it. A block whose markup carries into
 * the next (an unclosed tag) is rendered from its own source instead.
 */
export function sanitizeDiffBlocks(blocks: readonly DiffBlock[]): string[] {
  const markup = createMarkdownMarkupRenderer()(
    blocks.map((block, i) => ({ line: i, endLine: i + 1, html: block.html })),
  );
  if (typeof markup !== "string") return markup.map((block) => block.html);
  return blocks.map((block) => renderMarkdown(block.source));
}
