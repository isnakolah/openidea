/** What the list beside the canvas shows: every band as it stands on the sheet, with its designs under it. */
import type { DesignBook, DesignEntry, DesignFrame, DesignGroup, DesignPage } from "@/platform/ipc";
import { flyTo, whereIs, type CanvasPlace, type CanvasTop } from "./canvasApi";
import type { Wanted } from "./features";
import { entriesOf, findEntries, findPages, groupsOn, pagesOn } from "./model";
import type { BandKind } from "./place";
import { showOf, type Show } from "./standing";

export interface ListBand {
  /** As in the placement. */
  key: string;
  kind: BandKind;
  group: DesignGroup | null;
  pages: DesignPage[];
  /** Of Components and Assets, which have no pages. */
  entries: DesignEntry[];
}

export type ListRow =
  /** `found`: how many of it a search found; `null` without one. */
  | { type: "band"; key: string; band: ListBand; found: number | null }
  | { type: "page"; key: string; page: DesignPage }
  | { type: "entry"; key: string; entry: DesignEntry }
  | { type: "frame"; key: string; frame: DesignFrame };

/** A feature with more designs begins folded, as everything that is built does. */
const MOST_UNFOLDED = 12;

const bandKey = (band: string) => `band:${band}`;
const designKey = (design: string) => `design:${design}`;
const entryDesign = (entry: DesignEntry) => `entry:${entry.id}`;

/** What is coming, what is built, then Components and Assets. */
export function bandsOf(book: DesignBook): ListBand[] {
  const used = new Set(book.pages.map((p) => p.group));
  const shelf = (kind: "coming" | "built") =>
    groupsOn(book, kind === "coming" ? "next" : "built")
      // A group nothing is in yet is only in the list, where it gets its name and its first page.
      .filter(({ group, pages }) => pages.length > 0 || (kind === "coming" && group !== null && !used.has(group.id)))
      .map(({ group, pages }): ListBand => ({ key: `${kind}:${group?.id ?? ""}`, kind, group, pages, entries: [] }));
  const parts: ListBand[] = [
    { key: "components", kind: "components", group: null, pages: [], entries: entriesOf(book, "component") },
    { key: "assets", kind: "assets", group: null, pages: [], entries: entriesOf(book, "asset") },
  ];
  return [...shelf("coming"), ...shelf("built"), ...parts.filter((b) => b.entries.length > 0)];
}

export const unfoldedAtFirst = ({ kind, pages }: ListBand) => kind === "coming" && pages.length <= MOST_UNFOLDED;

const bandRow = (band: ListBand, found: number | null = null): ListRow => ({
  type: "band",
  key: bandKey(band.key),
  band,
  found,
});
const pageRow = (page: DesignPage): ListRow => ({ type: "page", key: designKey(page.id), page });
const entryRow = (entry: DesignEntry): ListRow => ({ type: "entry", key: designKey(entryDesign(entry)), entry });

/**
 * Bands and designs are rows of one level, so a page can be dragged into another group: the tree lets
 * rows change places only among the children of one parent.
 */
export function rowsOf(
  book: DesignBook,
  { query, only, isOpen }: { query: string; only: Show | null; isOpen: (band: ListBand) => boolean },
): ListRow[] {
  const bands = bandsOf(book);
  if (query.trim()) {
    const pages = new Map(findPages(book, query).map(({ page, frames }) => [page.id, frames]));
    const entries = new Set(findEntries(book, query).map((e) => e.id));
    return bands.flatMap((band) => {
      const found = [...band.pages.filter((p) => pages.has(p.id)), ...band.entries.filter((e) => entries.has(e.id))];
      if (!found.length) return [];
      return [
        bandRow(band, found.length),
        ...found.flatMap((of): ListRow[] =>
          "shelf" in of
            ? [
                pageRow(of),
                ...pages.get(of.id)!.map((frame): ListRow => ({ type: "frame", key: `frame:${frame.id}`, frame })),
              ]
            : [entryRow(of)],
        ),
      ];
    });
  }
  if (only !== null)
    return bands.flatMap((band) => {
      const pages = band.kind === "coming" ? band.pages.filter((p) => showOf(book, p) === only) : [];
      // What a filter found is not hidden again by a fold.
      return pages.length ? [bandRow(band), ...pages.map(pageRow)] : [];
    });
  const [first] = bands;
  // One band without a name has nothing to be told apart from.
  if (bands.length === 1 && first!.pages.length > 0 && first!.group === null) return first!.pages.map(pageRow);
  return bands.flatMap((band) => [
    bandRow(band),
    ...(isOpen(band) ? [...band.pages.map(pageRow), ...band.entries.map(entryRow)] : []),
  ]);
}

/** The row of what stands at the top of the canvas; the band's while its design has no row. */
export function markedRow(rows: readonly ListRow[], top: CanvasTop | null): string | null {
  if (!top) return null;
  const has = (key: string) => rows.some((r) => r.key === key);
  const design = top.design === null ? null : designKey(top.design);
  if (design !== null && has(design)) return design;
  const band = bandKey(top.band);
  return has(band) ? band : null;
}

/** What Enter goes to before a row was picked. */
export const firstFound = (rows: readonly ListRow[]): string | null => rows.find((r) => r.type !== "band")?.key ?? null;

/** The designs that stand back while only one kind is shown, by their keys on the canvas. */
export function fadedBy(book: DesignBook, only: Show | null): ReadonlySet<string> | null {
  if (only === null) return null;
  return new Set([
    ...pagesOn(book, "built").map((p) => p.id),
    ...pagesOn(book, "next").flatMap((p) => (showOf(book, p) === only ? [] : [p.id])),
    ...[...entriesOf(book, "component"), ...entriesOf(book, "asset")].map(entryDesign),
  ]);
}

export function placeOfRow(row: ListRow): CanvasPlace {
  switch (row.type) {
    case "band":
      return { at: "band", band: row.band.key };
    case "page":
      return { at: "design", design: row.page.id };
    case "entry":
      return { at: "design", design: entryDesign(row.entry) };
    case "frame":
      return { at: "spot", spot: row.frame.id };
  }
}

/** Whether something in a row is among `designs`; a band answers for its designs only while they are folded away. */
export const isAmong = (row: ListRow, designs: ReadonlySet<string>, open: boolean): boolean => {
  if (row.type === "page") return designs.has(row.page.id);
  if (row.type === "entry") return designs.has(entryDesign(row.entry));
  return row.type === "band" && !open && bandHas(row.band, designs);
};

export const bandHas = (band: ListBand, designs: ReadonlySet<string>) =>
  band.pages.some((p) => designs.has(p.id)) || band.entries.some((e) => designs.has(entryDesign(e)));

/** What is selected of Coming Next when it is several rows; a feature stands for all its designs. */
export function wantedOf(rows: readonly ListRow[], picked: ReadonlySet<string>): Wanted | null {
  const on = rows.filter(
    (r) =>
      picked.has(r.key) &&
      (r.type === "band" ? r.band.kind === "coming" : r.type === "page" && r.page.shelf === "next"),
  );
  if (on.length < 2) return null;
  const features = on.flatMap((r) => (r.type === "band" ? [r.band] : []));
  const covered = new Set(features.flatMap((f) => f.pages.map((p) => p.id)));
  const wanted = {
    groups: features.flatMap((f) => f.group?.id ?? []),
    pages: [
      ...on.flatMap((r) => (r.type === "page" && !covered.has(r.page.id) ? [r.page.id] : [])),
      ...features.flatMap((f) => (f.group ? [] : f.pages.map((p) => p.id))),
    ],
  };
  return wanted.groups.length || wanted.pages.length ? wanted : null;
}

/** Gives the canvas the keyboard where it stands. */
export function focusCanvas() {
  const at = whereIs();
  if (at) flyTo(at, { focus: true });
}
