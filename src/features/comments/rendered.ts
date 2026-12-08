/**
 * Comments on a rendered document's DOM: which block a point or element is in, the headings
 * above a place (its section), and where each thread's anchor is on screen now.
 */
import { type TextIndex, indexText, locateQuote, quoteAt, rangeAt } from "./anchor";
import type { BlockKind, BlockRef, CommentTarget, CommentThread } from "./model";

/** Blocks a comment can be on, innermost first by `closest`. Icons inside buttons don't count. */
const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, tr, pre, figure, img, [data-mermaid], svg";

export function kindOf(el: Element): BlockKind {
  const tag = el.tagName.toLowerCase();
  if (tag === "p") return "paragraph";
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "li") return "listItem";
  if (tag === "tr") return "tableRow";
  if (tag === "pre") return "code";
  if (tag === "img") return "image";
  return "diagram";
}

/** The block `node` is in, inside `content`. Diagrams count as a whole (their SVG's container). */
export function blockOf(content: Element, node: Node | null): HTMLElement | null {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  if (!el || !content.contains(el) || el.closest("button")) return null;
  const diagram = el.closest<HTMLElement>("[data-mermaid], figure");
  if (diagram && content.contains(diagram)) return diagram;
  const found = el.closest<HTMLElement>(BLOCK_SELECTOR);
  if (!found || !content.contains(found) || found === content) return null;
  // An inline SVG (an icon in text) isn't a block of its own.
  if (found.tagName.toLowerCase() === "svg" && found.getBoundingClientRect().height < 40) {
    return found.parentElement ? blockOf(content, found.parentElement) : null;
  }
  return found;
}

/** Every block of `kind` in `content`, in document order. */
function blocksOfKind(content: Element, kind: BlockKind): HTMLElement[] {
  return [...content.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)].filter(
    (b) => !b.closest("button") && blockOf(content, b) === b && kindOf(b) === kind,
  );
}

/** The document's content: the preview's blocks container, or the root itself. */
export function contentOf(root: HTMLElement): HTMLElement {
  return root.querySelector<HTMLElement>(":scope > [data-preview-blocks]") ?? root;
}

/** The headings above `node`, outermost first; a lone top heading (the title) is left out. */
export function sectionAt(content: Element, node: Node): string[] {
  const headings = [...content.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  const stack: { level: number; text: string }[] = [];
  for (const h of headings) {
    const before = h.contains(node) || !!(h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!before) break;
    const level = Number(h.tagName[1]);
    while (stack.length && stack[stack.length - 1]!.level >= level) stack.pop();
    stack.push({ level, text: (h.textContent ?? "").replace(/\s+/g, " ").trim() });
  }
  const tops = headings.filter((h) => h.tagName === "H1").length;
  if (stack.length > 1 && stack[0]!.level === 1 && tops === 1) stack.shift();
  return stack.map((s) => s.text).filter(Boolean);
}

/** A reference to `block` that finds it again: its text (or image) and its index. */
export function blockRef(content: Element, index: TextIndex, block: HTMLElement): BlockRef {
  const kind = kindOf(block);
  const position = blocksOfKind(content, kind).indexOf(block);
  const image =
    block instanceof HTMLImageElement ? (block.getAttribute("data-src") ?? block.getAttribute("src") ?? "") : undefined;
  const range = document.createRange();
  range.selectNodeContents(block);
  const before = document.createRange();
  before.setStart(content, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const text = range.toString();
  const quote = text.trim() ? quoteAt(index.text, start, start + Math.min(text.length, 300)) : null;
  return { quote, ...(image ? { image } : {}), index: Math.max(0, position) };
}

/** The block a reference points at now; null when it is gone. */
export function findBlock(
  content: Element,
  index: TextIndex,
  ref: BlockRef,
  kind: BlockKind | undefined,
): HTMLElement | null {
  if (ref.image) {
    const img = [...content.querySelectorAll<HTMLImageElement>("img")].find(
      (i) => i.getAttribute("data-src") === ref.image || i.getAttribute("src") === ref.image,
    );
    if (img) return img;
  }
  if (ref.quote) {
    const at = locateQuote(index.text, ref.quote);
    if (at.status === "found") {
      const range = rangeAt(index, at.start, Math.min(at.end, at.start + 1));
      const block = range && blockOf(content, range.startContainer);
      if (block) return block;
    }
    return null;
  }
  return kind ? (blocksOfKind(content, kind)[ref.index] ?? null) : null;
}

/** Where a thread's anchor is now, in the layer's coordinates. */
export type Placed =
  | {
      status: "found";
      /** Where its card opens: the right end of the quote's last line, or the pin. */
      x: number;
      y: number;
      /** The quoted text (text targets). */
      range?: Range;
      /** The pin or area's box (spot and area targets). */
      box?: { left: number; top: number; width: number; height: number };
      /** Text offset, for ordering. */
      order: number;
    }
  | { status: "gone"; nearest: { start: number; end: number; text: string } | null };

export function placeTarget(content: HTMLElement, index: TextIndex, target: CommentTarget, origin: DOMRect): Placed {
  if (target.kind === "line") return { status: "gone", nearest: null };
  if (target.kind === "text") {
    const at = locateQuote(index.text, target.quote);
    if (at.status === "gone") return at;
    const range = rangeAt(index, at.start, at.end);
    const rects = range ? [...range.getClientRects()].filter((r) => r.width || r.height) : [];
    const last = rects[rects.length - 1] ?? range?.getBoundingClientRect();
    if (!range || !last) return { status: "gone", nearest: null };
    return { status: "found", x: last.right - origin.left, y: last.top - origin.top, range, order: at.start };
  }
  const block = findBlock(content, index, target.block, target.blockKind);
  if (!block) return { status: "gone", nearest: null };
  const r = block.getBoundingClientRect();
  const left = r.left - origin.left + target.fx * r.width;
  const top = r.top - origin.top + target.fy * r.height;
  const order = target.block.quote?.start ?? target.block.index;
  if (target.kind === "pin")
    return { status: "found", x: left, y: top, order, box: { left, top, width: 0, height: 0 } };
  const width = target.fw * r.width;
  const height = target.fh * r.height;
  return { status: "found", x: left + width, y: top, order, box: { left, top, width, height } };
}

/** Every thread of the document placed, with the text index they were placed on. */
export function placeThreads(
  root: HTMLElement,
  threads: readonly CommentThread[],
  origin: DOMRect,
): { index: TextIndex; placed: Map<string, Placed> } {
  const content = contentOf(root);
  const index = indexText(content);
  const placed = new Map<string, Placed>();
  for (const t of threads) placed.set(t.id, placeTarget(content, index, t.target, origin));
  return { index, placed };
}
