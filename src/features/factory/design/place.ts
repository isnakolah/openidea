/**
 * Where every design of the book stands: one sheet, one path down. Worked out from the book alone, at 100 %.
 * `crates/ide-design/src/place.rs` has the same rule; `crates/ide-design/tests/place` holds them together.
 */
import type { DesignBook, DesignShelf } from "@/platform/ipc";
import type { Point, Rect } from "./viewport";

/** Between the states of a frame, and between options. */
export const BETWEEN_STATES = 80;
/** Between pages, and between screens, beside each other. */
export const BETWEEN_PAGES = 160;
/** Between lines under each other, also those of one stack. */
export const BETWEEN_LINES = 160;
/** From the end of a band to the top of the next one. */
export const BETWEEN_BANDS = 400;
/** From a band's top to its first line, for the band's title. */
export const ABOVE_BAND = 240;
/** From a design's top to its first frame, for its name. */
export const ABOVE_PAGE = 150;
/** The sheet is two frames of the usual width beside each other, and within these. */
export const LEAST_SHEET = 1800;
export const MOST_SHEET = 3000;
/** The least width and height of an entry's cell. */
export const LEAST_CELL = 200;
/** A page that can't be read, or has no frame yet, stands as one sheet of this size. */
export const BLANK = { width: 1400, height: 828 } as const;

/** Coming and built bands without a group are "Other", the last of their kind. */
export type BandKind = "coming" | "built" | "components" | "assets";

/** `built`: what the product looks like now. `asBuilt`: what a task built from the design. */
export type PlacedRole = "built" | "proposal" | "option" | "asBuilt" | "entry";

export interface PlacedFrame extends Rect {
  /** Unique, and the same as long as the frame is in the book: its spot, with more behind it when it is not the original. */
  key: string;
  /** `page/frame/state`; `page/frame` without a state, `page` for a blank sheet. Of an entry its frame's, else the entry's id. */
  spot: string;
  role: PlacedRole;
  /** `null` for an entry. */
  shelf: DesignShelf | null;
  /** `page/frame`; `null` for a blank sheet and an entry without a frame. */
  frame: string | null;
  state: string | null;
  entry: string | null;
  /** The option's letter. */
  option: string | null;
  /** Of an option once the choice is made: whether it is the one. `null` before, and for all else. */
  chosen: boolean | null;
  /** A built screen shown a second time, above its proposal: the original's key. */
  again: string | null;
  /** Of an original on Built: the key of the first proposal for it. */
  coming: string | null;
  /** Of `asBuilt`: the digest of the captured document, else of the Tester's picture. */
  built: { type: "document" | "picture"; digest: string } | null;
  /** The key of its band. */
  band: string;
  /** The key of the design whose column it stands in; for a screen shown again that of its proposal. */
  design: string;
  /** The key of its stack; `null` for an entry. */
  stack: string | null;
  /** Index in `Placement.lines`. */
  line: number;
}

/** The states of one frame, or all options of a choice, side by side. It may go on in more lines. */
export interface PlacedRun extends Rect {
  /** The key of its first frame. */
  key: string;
  role: PlacedRole;
  /** The frames whose states these are, `page/frame`: one, or the options in order. */
  of: readonly string[];
  /** Keys, in order. */
  frames: readonly string[];
}

/** One screen: what is built, what it becomes, and what was built from that, from top to bottom. */
export interface PlacedStack extends Rect {
  key: string;
  design: string;
  /** The Built frame it is about, `page/frame`, whether or not it is there yet. */
  screen: string;
  runs: readonly PlacedRun[];
}

/** A page of either shelf, or an entry. */
export interface PlacedDesign extends Rect {
  /** The page's id; `entry:<id>` for an entry. */
  key: string;
  page: string | null;
  entry: string | null;
  band: string;
  /** Index in `Placement.lines`. */
  line: number;
  stacks: readonly PlacedStack[];
  /** Keys, in the order they are read. */
  frames: readonly string[];
}

/** Designs beside each other; their first frames are level. */
export interface PlacedLine {
  band: string;
  /** Where the names begin. */
  top: number;
  bottom: number;
  /** Keys, left to right. */
  designs: readonly string[];
}

/** The title of a feature's part, over its first line, or of a page's row, over its first stack. */
export interface PlacedTitle extends Rect {
  key: string;
  of: "part" | "row";
  text: string;
  band: string;
  /** Of a row. */
  design: string | null;
}

export interface PlacedBand extends Rect {
  /** `coming:<group>`, `built:<group>`, `components`, `assets`; nothing after the colon for "Other". */
  key: string;
  kind: BandKind;
  /** The group's id; `null` for "Other" and for entries. */
  group: string | null;
  /** How many designs, or entries, stand in it. */
  count: number;
  /** The first of its lines in `Placement.lines`, and the one after its last. */
  lines: readonly [from: number, to: number];
}

/** Rectangles of bands and designs go from the first frame's top to the last one's end; the names stand above. */
export interface Placement {
  width: number;
  height: number;
  /** From top to bottom. */
  bands: readonly PlacedBand[];
  lines: readonly PlacedLine[];
  titles: readonly PlacedTitle[];
  /** In the order they are read. */
  designs: readonly PlacedDesign[];
  /** By `y`, then `x`. */
  frames: readonly PlacedFrame[];
  /** For each of `frames` the lowest end of it and all before it: where a search by rectangle begins. */
  reach: readonly number[];
  frameByKey: ReadonlyMap<string, PlacedFrame>;
  designByKey: ReadonlyMap<string, PlacedDesign>;
  bandByKey: ReadonlyMap<string, PlacedBand>;
  /** The original of each spot, never a screen shown again. */
  frameBySpot: ReadonlyMap<string, PlacedFrame>;
}

export type Direction = "up" | "down" | "left" | "right";

const later = (..._: unknown[]): never => {
  throw new Error("not written yet");
};

/** Places the whole book. The same book gives the same places. */
export function placeBook(book: DesignBook): Placement {
  return later(book);
}

/** The frames that touch `area`, by `y`, then `x`. */
export function framesIn(placement: Placement, area: Rect): PlacedFrame[] {
  return later(placement, area);
}

/** The designs whose column touches `area`, in the order they are read: those whose names are on the screen. */
export function designsIn(placement: Placement, area: Rect): PlacedDesign[] {
  return later(placement, area);
}

/** The frame that is nearest to `at`, by its rectangle, then by its middle; `null` in an empty book. */
export function nearestFrame(placement: Placement, at: Point): PlacedFrame | null {
  return later(placement, at);
}

/** The next frame in a direction, by the middles; down from a built screen it is what it becomes. `null` at an edge. */
export function nextFrame(placement: Placement, from: string, direction: Direction): PlacedFrame | null {
  return later(placement, from, direction);
}

/** The frame of a spot: `page/frame/state`, or `page/frame` and `page` for the first one there. */
export function frameAt(placement: Placement, spot: string): PlacedFrame | null {
  return later(placement, spot);
}

/** Where to fly for a spot: a state's frame, all states of `page/frame`, or the whole column of `page`. */
export function rectOfSpot(placement: Placement, spot: string): Rect | null {
  return later(placement, spot);
}

/** The column of a design, by its key: from its first frame to its last. */
export function rectOfDesign(placement: Placement, design: string): Rect | null {
  return later(placement, design);
}

/** A band by its key, as wide as the sheet. */
export function rectOfBand(placement: Placement, band: string): Rect | null {
  return later(placement, band);
}

/** Where Screens of the Book opens. */
export function firstBuiltBand(placement: Placement): PlacedBand | null {
  return later(placement);
}

/** The band at a height; between two bands the one above, before the first one the first. */
export function bandAt(placement: Placement, y: number): PlacedBand | null {
  return later(placement, y);
}

/** The design at a height, the nearest to `x` of those beside each other; between two lines the one that comes. */
export function designAt(placement: Placement, y: number, x = 0): PlacedDesign | null {
  return later(placement, y, x);
}
