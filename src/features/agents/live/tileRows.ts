/** The rows of a file a tile shows: from just above its last change on. Pure. */
import type { CodePage } from "./code";

export interface TileRow {
  key: string;
  /** 0-based, in the file as it was for a removed line. */
  line: number;
  kind: "same" | "added" | "removed";
  text: string;
  /** Where the line starts in the page's text; -1 for a removed one. */
  at: number;
}

/** More than the tallest tile shows. */
const MAX_ROWS = 40;
/** Lines above the change. */
const LEAD = 2;
/** The least rows a tile shows: the end of a change is among them. */
const LEAST = 12;

/** `shown`: the part of the text the rows are of, which starts at `from`. */
export function tileRows(page: CodePage): { rows: TileRow[]; shown: string; from: number } {
  const lines = page.text.split("\n");
  const last = page.last ?? { from: 0, to: 0 };
  const first = Math.max(0, last.from - LEAD, last.to + 1 - LEAST);
  let at = 0;
  for (let i = 0; i < first; i++) at += lines[i]!.length + 1;
  const from = at;
  const rows: TileRow[] = [];
  const addRemoved = (before: number) => {
    for (const r of page.removed)
      if (r.at === before)
        r.lines.forEach((text, i) =>
          rows.push({ key: `removed ${r.from + i}`, line: r.from + i, kind: "removed", text, at: -1 }),
        );
  };
  let i = first;
  for (; i < lines.length && rows.length < MAX_ROWS; i++) {
    addRemoved(i);
    const text = lines[i]!;
    const written = page.added.some((l) => i >= l.from && i <= l.to);
    const kind = page.state === "deleted" ? "removed" : written ? "added" : "same";
    rows.push({ key: String(i), line: i, kind, text, at });
    at += text.length + 1;
  }
  if (i === lines.length) addRemoved(i);
  return { rows: rows.slice(0, MAX_ROWS), shown: page.text.slice(from, at), from };
}
