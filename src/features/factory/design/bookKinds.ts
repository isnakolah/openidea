/** The sections of the Book: how many there are of each, and where a press goes. */
import type { DesignBook, DesignEntry, DesignFrame, DesignKind } from "@/platform/ipc";
import { openLargeCanvas, type CanvasPlace } from "./canvasApi";
import { entriesOf, kindOf, pagesOn } from "./model";
import { openEntry } from "./state";

/** Values, which are read as lists; everything else of the book is on the canvas. */
export const isFoundation = (kind: DesignKind) => kindOf(kind).group === "Foundations";

export function builtFrames(book: DesignBook): DesignFrame[] {
  const pages = new Set(pagesOn(book, "built").map((p) => p.id));
  return book.frames.filter((f) => pages.has(f.page));
}

/** Of `entries` the screens that are on no built page. */
export function looseScreens(book: DesignBook, entries: readonly DesignEntry[]): DesignEntry[] {
  const built = new Set(builtFrames(book).map((f) => f.id));
  return entries.filter((e) => e.kind === "screen" && !built.has(e.frame ?? ""));
}

interface KindCount {
  /** "5 + 1": in use, and proposed or being drawn. */
  text: string;
  fresh: number;
}

/** The number is what a press shows; `null` where there is nothing. */
export function countOfKind(book: DesignBook, kind: DesignKind): KindCount | null {
  const entries = entriesOf(book, kind);
  if (kind === "screen") {
    const count = builtFrames(book).length + looseScreens(book, entries).length;
    return count ? { text: String(count), fresh: 0 } : null;
  }
  if (!entries.length) return null;
  const fresh = entries.filter((e) => e.state !== "inUse").length;
  return { text: fresh ? `${entries.length - fresh} + ${fresh}` : String(entries.length), fresh };
}

/** Where a section opens the canvas; `null` for one that is a list. */
export function placeOfKind(kind: DesignKind): CanvasPlace | null {
  if (kind === "screen") return { at: "built" };
  if (kind === "component") return { at: "band", band: "components" };
  return kind === "asset" ? { at: "band", band: "assets" } : null;
}

/** Where an entry stands on the canvas; `null` for a value, and for one without a place there. */
export function placeOfEntry(book: DesignBook, entry: DesignEntry): CanvasPlace | null {
  if (isFoundation(entry.kind)) return null;
  if (entry.kind !== "screen") return entry.state === "retired" ? null : { at: "design", design: `entry:${entry.id}` };
  const frame = book.frames.find((f) => f.id === entry.frame && book.pages.some((p) => p.id === f.page));
  return frame ? { at: "spot", spot: frame.id } : null;
}

/** Shows an entry where it stands, else its facts in the Book. */
export function showEntry(book: DesignBook, entry: DesignEntry) {
  const place = placeOfEntry(book, entry);
  if (place) void openLargeCanvas(place, { choose: true });
  else openEntry(entry.id, entry.kind);
}
