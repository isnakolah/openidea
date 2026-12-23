/** What the columns of a written table hold, and how wide the person made them. */
import { create } from "zustand";

/** 38, 22:00, 1,240.50, €38.50, 12 %, 640 MB; not a date, a version or a ticket. */
const NUMBER =
  /^[(+\-−±~≈<>≤≥]*\s?(?:[€$£¥₹]\s?)?[+\-−]?\d+(?:[.,:'’\u00a0\u202f ]\d+)*(?:\s?(?:%|‰|[€$£¥₹]|[a-zµ]{1,3}|[KMGT]?i?B|°C?))?\)?$/i;
const VERSION = /^(?!\d{1,3}(?:\.\d{3})+(?!\d))\d+\.\d+\.\d+/;
/** A cell that says there is no value. */
const NOTHING = /^(?:[-–—?]|n\/a)?$/i;

/** From here on a cell needs room for a few words on each line. */
const LONG = 24;
/** The first column keeps its words on one line up to here: it stays in sight while the others scroll. */
const NAME = 40;

export type ColumnKind = "number" | "long" | "short";

const isNumber = (cell: string) => NUMBER.test(cell) && !VERSION.test(cell);

/** By all its rows: a single word in a column makes it one of words. `rows` without the head. */
export function columnKinds(rows: readonly (readonly string[])[], count: number): ColumnKind[] {
  return Array.from({ length: count }, (_, i) => {
    const cells = rows.map((r) => (r[i] ?? "").trim()).filter((c) => !NOTHING.test(c));
    if (cells.length > 0 && cells.every(isNumber)) return "number";
    return cells.some((c) => c.length >= (i === 0 ? NAME : LONG)) ? "long" : "short";
  });
}

export const LEAST_WIDTH = 56;
export const WIDTH_STEP = 16;

/** `widths` with column `at` made `width` wide; no other column moves. */
export const resized = (widths: readonly number[], at: number, width: number): readonly number[] =>
  widths.map((w, i) => (i === at ? Math.max(LEAST_WIDTH, Math.round(width)) : w));

/** By the table's id, while the window is open. */
const useWidths = create<Readonly<Record<string, readonly number[]>>>(() => ({}));

/** The widths of the table's columns once the person moved an edge; undefined while they follow the words. */
export function useColumnWidths(id: string, count: number): readonly number[] | undefined {
  const widths = useWidths((s) => s[id]);
  // The text was edited since, and the table has other columns.
  return widths?.length === count ? widths : undefined;
}

export const setColumnWidths = (id: string, widths: readonly number[]) => useWidths.setState({ [id]: widths });

export const resetColumnWidths = (id: string) =>
  useWidths.setState((s) => Object.fromEntries(Object.entries(s).filter(([key]) => key !== id)), true);

/** For a spreadsheet: a cell for each tab, a row for each line. */
export const tabSeparated = (rows: readonly (readonly string[])[]): string =>
  rows.map((r) => r.map((cell) => cell.replace(/\s+/g, " ").trim()).join("\t")).join("\n");
