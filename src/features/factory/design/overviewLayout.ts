/** Where the designs of Coming Next lie when many of them are looked at: all features, or one of them. */
import type { DesignBook, DesignFrame, DesignPage } from "@/platform/ipc";
import { isBig, partsOf, type Feature } from "./features";
import { framesOn, sizeOf } from "./model";
import type { Point, Rect } from "./viewport";

export interface OverviewItem extends Rect {
  /** Of the frame, or of the page when nothing is on it. */
  id: string;
  page: DesignPage;
  frame: DesignFrame | null;
}

export interface OverviewSection extends Point {
  width: number;
  of:
    | { type: "feature"; feature: Feature }
    | { type: "design"; page: DesignPage }
    | { type: "part"; title: string | null };
  items: OverviewItem[];
}

const LEFT = 32;
/** From a heading to its pictures. */
export const HEADING = 36;
/** Sections go on under each other past this. */
const MOST_WIDE = 2400;

const itemOf = (page: DesignPage, frame: DesignFrame | null, box: Rect): OverviewItem => ({
  ...box,
  id: frame?.id ?? page.id,
  page,
  frame,
});

/** Lays sections of their own size beside each other, line by line; each is given with its pictures at 0, 0. */
function flow(sections: readonly OverviewSection[], gap: number, most: number, top: number): OverviewSection[] {
  let [x, y, line] = [LEFT, top, 0];
  return sections.map((s) => {
    if (x > LEFT && x + s.width > most) {
      x = LEFT;
      y += line + gap;
      line = 0;
    }
    const placed = { ...s, x, y, items: s.items.map((i) => ({ ...i, x: x + i.x, y: y + HEADING + i.y })) };
    line = Math.max(line, HEADING + Math.max(0, ...s.items.map((i) => i.y + i.height)));
    x += s.width + gap;
    return placed;
  });
}

const THUMB = { width: 104, height: 145 };
const THUMB_GAP = 10;
/** Room for the name of a feature with few designs. */
const LEAST_WIDE = 218;

const columnsOf = (count: number) => (count > 12 ? 10 : Math.min(count, 4));

/** One section for each feature, with a small picture of each design. */
export function layOutShelf(book: DesignBook, features: readonly Feature[]): OverviewSection[] {
  const sections = features
    .filter((f) => f.pages.length > 0)
    .map((feature): OverviewSection => {
      const columns = columnsOf(feature.pages.length);
      return {
        x: 0,
        y: 0,
        width: Math.max(LEAST_WIDE, columns * (THUMB.width + THUMB_GAP) - THUMB_GAP),
        of: { type: "feature", feature },
        items: feature.pages.map((page, i) =>
          itemOf(page, framesOn(book, page)[0] ?? null, {
            ...THUMB,
            x: (i % columns) * (THUMB.width + THUMB_GAP),
            y: Math.floor(i / columns) * (THUMB.height + THUMB_GAP),
          }),
        ),
      };
    });
  return flow(sections, 32, 1200, 44);
}

const SMALL = { width: 62, height: 84 };
const SMALL_STEP = 70;
const SMALL_ROW = 92;
const IN_A_ROW = 14;
const EMPTY = { width: 240, height: 320 };
const FRAME_GAP = 40;

/** One section for each design with its frames side by side; a big feature by its parts, small and without names. */
export function layOutFeature(book: DesignBook, feature: Feature, pages: readonly DesignPage[]): OverviewSection[] {
  if (isBig(feature, feature.pages)) {
    let y = 14;
    return partsOf(feature, pages).map((part) => {
      const top = y + 24;
      const section: OverviewSection = {
        x: LEFT,
        y,
        width: IN_A_ROW * SMALL_STEP,
        of: { type: "part", title: part.title },
        items: part.pages.map((page, i) =>
          itemOf(page, framesOn(book, page)[0] ?? null, {
            ...SMALL,
            x: LEFT + (i % IN_A_ROW) * SMALL_STEP,
            y: top + Math.floor(i / IN_A_ROW) * SMALL_ROW,
          }),
        ),
      };
      y = top + Math.ceil(part.pages.length / IN_A_ROW) * SMALL_ROW + 16;
      return section;
    });
  }
  const sections = pages.map((page): OverviewSection => {
    let x = 0;
    const items = framesOn(book, page).map((frame) => {
      const item = itemOf(page, frame, { ...sizeOf(frame, frame.states[0]), x, y: 0 });
      x += item.width + FRAME_GAP;
      return item;
    });
    if (!items.length) {
      items.push(itemOf(page, null, { ...EMPTY, x: 0, y: 0 }));
      x = EMPTY.width + FRAME_GAP;
    }
    return { x: 0, y: 0, width: x - FRAME_GAP, of: { type: "design", page }, items };
  });
  return flow(sections, 52, MOST_WIDE, 56);
}
