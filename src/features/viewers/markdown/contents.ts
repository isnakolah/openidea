/**
 * The Read view's Contents: the rendered document's headings, which one the reader is in, and
 * how far through the document they are.
 */

export interface DocumentHeading {
  /** The heading element's id (anchor). */
  id: string;
  /** 1–6. */
  level: number;
  text: string;
}

export interface ContentsEntry extends DocumentHeading {
  /** Indent steps below the shallowest level listed. */
  depth: number;
}

/** Levels deeper than this stay out of the Contents. */
const MAX_LEVEL = 3;

/**
 * The entries the sidebar lists: headings down to h3, without a lone first h1 (the document's
 * title), indented from the shallowest level listed.
 */
export function contentsEntries(headings: readonly DocumentHeading[]): ContentsEntry[] {
  let listed = headings.filter((h) => h.level <= MAX_LEVEL && h.text.trim());
  const titles = listed.filter((h) => h.level === 1);
  if (titles.length === 1 && listed[0] === titles[0]) listed = listed.slice(1);
  if (!listed.length) return [];
  const top = Math.min(...listed.map((h) => h.level));
  return listed.map((h) => ({
    ...h,
    text: h.text.trim(),
    depth: h.level - top,
  }));
}

/**
 * Index of the entry the reader is in: the last one whose top (`tops`, in scroll coordinates,
 * ascending) is at or above `scrollTop + slack`; the first while above it, the last at the end.
 */
export function currentEntry(tops: readonly number[], scrollTop: number, slack: number, atEnd = false): number {
  if (!tops.length) return -1;
  if (atEnd) return tops.length - 1;
  let current = 0;
  for (let i = 0; i < tops.length; i++) {
    if (tops[i]! <= scrollTop + slack) current = i;
    else break;
  }
  return current;
}

/** The share of the document scrolled past, 0–1. */
export function readingProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const max = scrollHeight - clientHeight;
  if (max <= 0) return 1;
  return Math.min(1, Math.max(0, scrollTop / max));
}

const HEADING = /<h([1-6]) id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;
const ENTITY = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi;
const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeEntities(s: string): string {
  return s.replace(ENTITY, (_, e: string) => {
    const lower = e.toLowerCase();
    if (lower.startsWith("#x")) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number(lower.slice(1)));
    return NAMED[lower] ?? e;
  });
}

/** The headings (with their anchors) in rendered preview HTML, in document order. */
export function headingsInHtml(chunks: readonly string[]): DocumentHeading[] {
  const out: DocumentHeading[] = [];
  for (const html of chunks) {
    for (const m of html.matchAll(HEADING)) {
      out.push({
        id: decodeEntities(m[2]!),
        level: Number(m[1]),
        text: decodeEntities(m[3]!.replace(/<[^>]*>/g, "")),
      });
    }
  }
  return out;
}
