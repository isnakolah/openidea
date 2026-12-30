/**
 * Where every design of the book stands: one sheet, one path down. Worked out from the book alone, at 100 %.
 * `crates/ide-design/src/place.rs` has the same rule; `crates/ide-design/tests/place` holds them together.
 */
import type { DesignBook, DesignBuilt, DesignEntry, DesignFrame, DesignPage, DesignShelf } from "@/platform/ipc";
import { screenOf, sizeOf, spotOf } from "./model";
import { boundsOf, intersects, type Point, type Rect } from "./viewport";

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

// ---------------------------------------------------------------------------
// Placing. Everything is laid out from its own corner first, and moved to its place on the sheet at the end.

interface Draft {
  key: string;
  screen: string;
  row: string | null;
  runs: { role: PlacedRole; frames: PlacedFrame[] }[];
}

interface Laid {
  design: PlacedDesign;
  frames: PlacedFrame[];
  titles: PlacedTitle[];
  /** Its first frame has a row's title over it. */
  headed: boolean;
}

interface Section {
  title: { key: string; text: string } | null;
  laid: Laid[];
}

type FrameFacts = Pick<PlacedFrame, "key" | "spot" | "role" | "shelf" | "width" | "height"> & Partial<PlacedFrame>;

const frameWith = (facts: FrameFacts): PlacedFrame => ({
  x: 0,
  y: 0,
  frame: null,
  state: null,
  entry: null,
  option: null,
  chosen: null,
  again: null,
  coming: null,
  built: null,
  band: "",
  design: "",
  stack: null,
  line: 0,
  ...facts,
});

function sheetOf(book: DesignBook): number {
  const counts = new Map<number, number>();
  for (const frame of book.frames)
    for (const state of frame.states) {
      const { width } = sizeOf(frame, state);
      counts.set(width, (counts.get(width) ?? 0) + 1);
    }
  let [usual, most] = [0, 0];
  // Of widths that are as common as each other the largest.
  for (const [width, count] of counts)
    if (count > most || (count === most && width > usual)) [usual, most] = [width, count];
  return Math.min(MOST_SHEET, Math.max(LEAST_SHEET, 2 * usual + BETWEEN_PAGES));
}

/** Puts boxes beside each other, line by line, from `top` on. */
function flow(boxes: readonly Rect[], gap: number, sheet: number, top: number) {
  let [x, y, width, bottom] = [0, top, 0, top];
  for (const box of boxes) {
    if (x > 0 && x + box.width > sheet) {
      x = 0;
      y = bottom + BETWEEN_LINES;
    }
    box.x = x;
    box.y = y;
    x += box.width + gap;
    width = Math.max(width, box.x + box.width);
    bottom = Math.max(bottom, y + box.height);
  }
  return { width, bottom };
}

function shift(things: readonly Point[], x: number, y: number) {
  for (const thing of things) {
    thing.x += x;
    thing.y += y;
  }
}

const statesOf = (
  frame: DesignFrame,
  role: PlacedRole,
  shelf: DesignShelf,
  more: Partial<PlacedFrame> = {},
): PlacedFrame[] =>
  (frame.states.length ? frame.states : [undefined]).map((state) => {
    const spot = spotOf(frame, state);
    return frameWith({
      key: spot,
      spot,
      role,
      shelf,
      ...sizeOf(frame, state),
      frame: frame.id,
      state: state?.id ?? null,
      ...more,
    });
  });

/** The screens of a page, each with what is built, what it becomes, and what was built from that. */
function stacksOf(page: DesignPage, frames: readonly DesignFrame[], built: ReadonlyMap<string, DesignFrame>): Draft[] {
  if (!frames.length) {
    const role = page.shelf === "built" ? "built" : "proposal";
    const blank = frameWith({ key: page.id, spot: page.id, role, shelf: page.shelf, ...BLANK });
    return [{ key: page.id, screen: page.id, row: null, runs: [{ role, frames: [blank] }] }];
  }
  if (page.shelf === "built")
    return frames.map((f) => ({
      key: f.id,
      screen: f.id,
      row: f.row,
      runs: [{ role: "built", frames: statesOf(f, "built", "built") }],
    }));

  const stacks = new Map<string, Draft>();
  for (const frame of frames) {
    const screen = screenOf(frame);
    const from = built.get(screen);
    // Options for a screen that is not there yet stand side by side all the same.
    const about = frame.option !== null && !from ? `option ${frame.row ?? ""}` : screen;
    let stack = stacks.get(about);
    if (!stack) {
      stack = { key: frame.id, screen, row: frame.row, runs: [] };
      if (from) {
        const again = statesOf(from, "built", "built").map((f) => ({ ...f, key: `${f.key}@${page.id}`, again: f.key }));
        stack.runs.push({ role: "built", frames: again });
      }
      stacks.set(about, stack);
    }
    if (frame.option === null) {
      stack.runs.push({ role: "proposal", frames: statesOf(frame, "proposal", "next") });
      continue;
    }
    const chosen = page.choice?.state === "chosen" ? frame.option === page.choice.chosen : null;
    const states = statesOf(frame, "option", "next", { option: frame.option, chosen });
    const options = stack.runs.find((r) => r.role === "option");
    if (options) options.frames.push(...states);
    else stack.runs.push({ role: "option", frames: states });
  }
  const drafts = [...stacks.values()];
  if (page.built) addBuilt(drafts, page.built);
  return drafts;
}

/**
 * What a picture was built from that says nothing of what is on it: the chosen option, else the last design. A
 * sketch beside options is not what they are chosen from.
 */
function builtFrom(stacks: readonly Draft[]): PlacedFrame | undefined {
  const drawn = stacks.flatMap((s) => s.runs.flatMap((r) => (r.role === "built" ? [] : r.frames)));
  const chosen = drawn.find((f) => f.chosen === true);
  if (chosen) return chosen;
  const open = drawn.filter((f) => f.chosen !== false);
  const last = open.findLast((f) => f.option !== null) ?? open.at(-1);
  return last && open.find((f) => f.frame === last.frame);
}

/** Under each design what a task built from it: the captured document, else the Tester's picture. */
function addBuilt(stacks: readonly Draft[], built: DesignBuilt) {
  const from = built.frames.length === 0 ? builtFrom(stacks) : undefined;
  for (const stack of stacks) {
    const runs = new Map<string, PlacedFrame[]>();
    for (const f of stack.runs.flatMap((r) => (r.role === "built" ? [] : r.frames))) {
      if (f.chosen === false) continue;
      const found = built.frames.find((b) => b.frame === f.frame && b.state === f.state);
      const document = found?.document ?? null;
      const picture = found || f === from ? built.picture : null;
      const digest = document ?? picture;
      if (digest === null) continue;
      const type = document === null ? "picture" : "document";
      const asBuilt: PlacedFrame = {
        ...f,
        key: `${f.key}#built`,
        role: "asBuilt",
        option: null,
        chosen: null,
        built: { type, digest },
      };
      const run = runs.get(f.frame ?? f.key);
      if (run) run.push(asBuilt);
      else runs.set(f.frame ?? f.key, [asBuilt]);
    }
    for (const frames of runs.values()) stack.runs.push({ role: "asBuilt", frames });
  }
}

function layOutStack(draft: Draft, design: string, sheet: number): PlacedStack {
  let [top, width, height] = [0, 0, 0];
  const runs = draft.runs.map(({ role, frames }): PlacedRun => {
    const line = flow(frames, BETWEEN_STATES, sheet, top);
    for (const f of frames) [f.design, f.stack] = [design, draft.key];
    const run: PlacedRun = {
      key: frames[0]!.key,
      role,
      of: [...new Set(frames.map((f) => f.frame ?? f.key))],
      frames: frames.map((f) => f.key),
      x: 0,
      y: top,
      width: line.width,
      height: line.bottom - top,
    };
    width = Math.max(width, line.width);
    height = line.bottom;
    top = line.bottom + BETWEEN_LINES;
    return run;
  });
  return { key: draft.key, design, screen: draft.screen, runs, x: 0, y: 0, width, height };
}

function layOutPage(page: DesignPage, drafts: readonly Draft[], sheet: number): Laid {
  const stacks: PlacedStack[] = [];
  const titles: PlacedTitle[] = [];
  const frames: PlacedFrame[] = [];
  const known = new Set(page.rows.map((r) => r.id));
  let [top, width, height, headed] = [0, 0, 0, false];
  for (const row of [null, ...page.rows]) {
    const here = drafts.filter((d) => (d.row !== null && known.has(d.row) ? d.row : null) === (row?.id ?? null));
    if (!here.length) continue;
    if (row?.title) {
      if (stacks.length) top += ABOVE_PAGE;
      else headed = true;
      const key = `row:${page.id}/${row.id}`;
      const place = { x: 0, y: top - ABOVE_PAGE, width: 0, height: ABOVE_PAGE };
      titles.push({ key, of: "row", text: row.title, band: "", design: page.id, ...place });
    }
    const laid = here.map((d) => layOutStack(d, page.id, sheet));
    const line = flow(laid, BETWEEN_PAGES, sheet, top);
    laid.forEach((stack, i) => {
      shift(stack.runs, stack.x, stack.y);
      for (const run of here[i]!.runs) {
        shift(run.frames, stack.x, stack.y);
        frames.push(...run.frames);
      }
    });
    stacks.push(...laid);
    width = Math.max(width, line.width);
    height = line.bottom;
    top = line.bottom + BETWEEN_LINES;
  }
  for (const title of titles) title.width = width;
  const design: PlacedDesign = {
    key: page.id,
    page: page.id,
    entry: null,
    band: "",
    line: 0,
    stacks,
    frames: frames.map((f) => f.key),
    x: 0,
    y: 0,
    width,
    height,
  };
  return { design, frames, titles, headed };
}

function layOutEntry(entry: DesignEntry, frames: ReadonlyMap<string, DesignFrame>): Laid {
  const key = `entry:${entry.id}`;
  const drawn = entry.frame === null ? undefined : frames.get(entry.frame);
  const state = drawn?.states[0];
  const size = drawn ? sizeOf(drawn, state) : { width: entry.width ?? LEAST_CELL, height: LEAST_CELL };
  const frame = frameWith({
    key,
    spot: drawn ? spotOf(drawn, state) : entry.id,
    role: "entry",
    shelf: null,
    ...size,
    frame: drawn?.id ?? null,
    state: state?.id ?? null,
    entry: entry.id,
    design: key,
  });
  const design: PlacedDesign = {
    key,
    page: null,
    entry: entry.id,
    band: "",
    line: 0,
    stacks: [],
    frames: [key],
    x: 0,
    y: 0,
    width: Math.max(LEAST_CELL, size.width),
    height: Math.max(LEAST_CELL, size.height),
  };
  return { design, frames: [frame], titles: [], headed: false };
}

/** Places the whole book. The same book gives the same places. */
export function placeBook(book: DesignBook): Placement {
  const sheet = sheetOf(book);
  const byPage = new Map<string, DesignFrame[]>(book.pages.map((p) => [p.id, []]));
  for (const frame of book.frames) byPage.get(frame.page)?.push(frame);
  const byId = new Map(book.frames.map((f) => [f.id, f]));
  const built = new Map(
    book.pages.filter((p) => p.shelf === "built").flatMap((p) => byPage.get(p.id)!.map((f) => [f.id, f] as const)),
  );

  const bands: PlacedBand[] = [];
  const lines: PlacedLine[] = [];
  const titles: PlacedTitle[] = [];
  const designs: PlacedDesign[] = [];
  const frames: PlacedFrame[] = [];
  let top = 0;

  const addBand = (key: string, kind: BandKind, group: string | null, sections: readonly Section[]) => {
    const from = lines.length;
    let [y, first, bottom, count] = [top + ABOVE_BAND, null as number | null, 0, 0];
    for (const { title, laid } of sections) {
      const boxes = laid.map((l) => l.design);
      flow(boxes, BETWEEN_PAGES, sheet, 0);
      for (let at = 0; at < laid.length;) {
        let end = at + 1;
        while (end < laid.length && boxes[end]!.y === boxes[at]!.y) end++;
        const line = laid.slice(at, end);
        const start = y;
        if (at === 0 && title) {
          const place = { x: 0, y, width: sheet, height: ABOVE_PAGE };
          titles.push({ ...title, of: "part", band: key, design: null, ...place });
          y += ABOVE_PAGE;
        }
        y += line.some((l) => l.headed) ? 2 * ABOVE_PAGE : ABOVE_PAGE;
        first ??= y;
        for (const { design, frames: own, titles: rows } of line) {
          const { x } = design;
          [design.y, design.band, design.line] = [y, key, lines.length];
          for (const stack of design.stacks) {
            shift([stack], x, y);
            shift(stack.runs, x, y);
          }
          shift(own, x, y);
          for (const f of own) [f.band, f.line] = [key, lines.length];
          shift(rows, x, y);
          for (const row of rows) row.band = key;
          designs.push(design);
          frames.push(...own);
          titles.push(...rows);
        }
        bottom = Math.max(...line.map((l) => y + l.design.height));
        lines.push({ band: key, top: start, bottom, designs: line.map((l) => l.design.key) });
        y = bottom + BETWEEN_LINES;
        at = end;
        count += line.length;
      }
    }
    if (first === null) return;
    const place = { x: 0, y: first, width: sheet, height: bottom - first };
    bands.push({ key, kind, group, count, lines: [from, lines.length], ...place });
    top = bottom + BETWEEN_BANDS;
  };

  const groups = new Map(book.groups.map((g) => [g.id, g]));
  for (const [kind, shelf] of [
    ["coming", "next"],
    ["built", "built"],
  ] as const) {
    const byGroup = new Map<string | null, DesignPage[]>();
    for (const page of book.pages.filter((p) => p.shelf === shelf)) {
      const group = page.group !== null && groups.has(page.group) ? page.group : null;
      const pages = byGroup.get(group);
      if (pages) pages.push(page);
      else byGroup.set(group, [page]);
    }
    for (const id of [...groups.keys(), null]) {
      const pages = byGroup.get(id);
      if (!pages) continue;
      const parts = (id === null ? undefined : groups.get(id)?.parts) ?? [];
      const known = new Set(parts.map((p) => p.id));
      const sections = [...parts, null].map((part): Section => {
        const own = pages.filter((p) => (p.part != null && known.has(p.part) ? p.part : null) === (part?.id ?? null));
        return {
          title: part?.title ? { key: `part:${id ?? ""}/${part.id}`, text: part.title } : null,
          laid: own.map((p) => layOutPage(p, stacksOf(p, byPage.get(p.id)!, built), sheet)),
        };
      });
      addBand(`${kind}:${id ?? ""}`, kind, id, sections);
    }
  }
  for (const [key, kind] of [
    ["components", "component"],
    ["assets", "asset"],
  ] as const) {
    const entries = book.entries.filter((e) => e.kind === kind && e.state !== "retired");
    addBand(key, key, null, [{ title: null, laid: entries.map((e) => layOutEntry(e, byId)) }]);
  }

  const coming = new Map<string, string>();
  const frameByKey = new Map(frames.map((f) => [f.key, f]));
  for (const stack of designs.flatMap((d) => d.stacks)) {
    if (stack.runs[0]?.role !== "built" || stack.runs.length < 2 || coming.has(stack.screen)) continue;
    const next = stack.runs[1]!.frames.find((key) => frameByKey.get(key)?.chosen !== false);
    if (next !== undefined) coming.set(stack.screen, next);
  }
  const frameBySpot = new Map<string, PlacedFrame>();
  for (const f of frames) {
    if (f.role === "built" && f.again === null && f.frame !== null) f.coming = coming.get(f.frame) ?? null;
    if (f.again === null && f.role !== "asBuilt" && !frameBySpot.has(f.spot)) frameBySpot.set(f.spot, f);
  }

  frames.sort((a, b) => a.y - b.y || a.x - b.x);
  let lowest = 0;
  return {
    width: sheet,
    height: lines.at(-1)?.bottom ?? 0,
    bands,
    lines,
    titles,
    designs,
    frames,
    reach: frames.map((f) => (lowest = Math.max(lowest, f.y + f.height))),
    frameByKey,
    designByKey: new Map(designs.map((d) => [d.key, d])),
    bandByKey: new Map(bands.map((b) => [b.key, b])),
    frameBySpot,
  };
}

// ---------------------------------------------------------------------------
// Looking up

/** The first of `count` things in order that passes; `count` when none does. */
function firstOf(count: number, passes: (index: number) => boolean): number {
  let [low, high] = [0, count];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (passes(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });
const middleOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** From a number to a stretch; 0 inside it. */
const outside = (at: number, from: number, size: number) => Math.max(from - at, 0, at - from - size);

/** The frames that touch `area`, by `y`, then `x`. */
export function framesIn({ frames, reach }: Placement, area: Rect): PlacedFrame[] {
  const found: PlacedFrame[] = [];
  const end = area.y + area.height;
  for (let i = firstOf(frames.length, (n) => reach[n]! > area.y); i < frames.length && frames[i]!.y < end; i++)
    if (intersects(frames[i]!, area)) found.push(frames[i]!);
  return found;
}

/** The designs whose column touches `area`, in the order they are read: those whose names are on the screen. */
export function designsIn({ lines, designByKey }: Placement, area: Rect): PlacedDesign[] {
  const found: PlacedDesign[] = [];
  const end = area.y + area.height;
  for (let i = firstOf(lines.length, (n) => lines[n]!.bottom > area.y); i < lines.length && lines[i]!.top < end; i++)
    for (const key of lines[i]!.designs) {
      const design = designByKey.get(key)!;
      if (intersects(design, area)) found.push(design);
    }
  return found;
}

/** The frame that is nearest to `at`, by its rectangle, then by its middle; `null` in an empty book. */
export function nearestFrame({ frames, reach }: Placement, at: Point): PlacedFrame | null {
  let best = { index: -1, gap: Infinity, middle: Infinity };
  const look = (index: number) => {
    const f = frames[index]!;
    const gap = Math.hypot(outside(at.x, f.x, f.width), outside(at.y, f.y, f.height));
    const middle = distance(middleOf(f), at);
    const nearer = gap - best.gap || middle - best.middle || index - best.index;
    if (best.index < 0 || nearer < 0) best = { index, gap, middle };
  };
  const below = firstOf(frames.length, (n) => frames[n]!.y >= at.y);
  for (let i = below; i < frames.length && frames[i]!.y - at.y <= best.gap; i++) look(i);
  for (let i = below - 1; i >= 0 && at.y - reach[i]! <= best.gap; i--) look(i);
  return frames[best.index] ?? null;
}

const nearestOf = (frames: readonly PlacedFrame[], at: Point): PlacedFrame | null => {
  let [best, least]: [PlacedFrame | null, number] = [null, Infinity];
  for (const f of frames) {
    const far = distance(middleOf(f), at);
    if (far < least) [best, least] = [f, far];
  }
  return best;
};

/** The next frame in a direction, by the middles; down from a built screen it is what it becomes. `null` at an edge. */
export function nextFrame(placement: Placement, from: string, direction: Direction): PlacedFrame | null {
  const { frames, reach, frameByKey, designByKey, width } = placement;
  const start = frameByKey.get(from);
  if (!start) return null;
  const middle = middleOf(start);
  if (direction === "left" || direction === "right") {
    // A frame can be wider than the sheet, and so end anywhere past it.
    const beside =
      direction === "left"
        ? { x: 0, width: start.x }
        : { x: start.x + start.width, width: Math.max(width, start.x + start.width) };
    const inLine = framesIn(placement, { ...beside, y: start.y, height: start.height });
    return nearestOf(
      inLine.filter((f) => (direction === "left" ? f.x + f.width <= start.x : f.x >= start.x + start.width)),
      middle,
    );
  }

  if (direction === "down" && start.role === "built") {
    const runs = designByKey.get(start.design)?.stacks.find((s) => s.key === start.stack)?.runs ?? [];
    const next = runs[runs.findIndex((r) => r.frames.includes(from)) + 1];
    if (next) {
      const becomes = next.frames.map((key) => frameByKey.get(key)!);
      return becomes.find((f) => f.state === start.state && f.chosen !== false) ?? nearestOf(becomes, middle);
    }
  }

  let [best, least]: [PlacedFrame | null, number] = [null, Infinity];
  const look = (f: PlacedFrame) => {
    const far = distance(middleOf(f), middle);
    if (far < least) [best, least] = [f, far];
  };
  if (direction === "down") {
    const end = start.y + start.height;
    for (let i = firstOf(frames.length, (n) => frames[n]!.y >= end); i < frames.length; i++) {
      if (frames[i]!.y - middle.y > least) break;
      look(frames[i]!);
    }
  } else {
    for (let i = firstOf(frames.length, (n) => frames[n]!.y >= start.y) - 1; i >= 0; i--) {
      if (middle.y - reach[i]! > least) break;
      if (frames[i]!.y + frames[i]!.height <= start.y) look(frames[i]!);
    }
  }
  return best;
}

/** The originals of `page/frame`, or of all of `page`. */
function originalsOf({ designByKey, frameByKey }: Placement, spot: string): PlacedFrame[] {
  const [page, frame] = spot.split("/");
  const own = (designByKey.get(page!)?.frames ?? []).map((key) => frameByKey.get(key)!);
  return own.filter(
    (f) => f.again === null && f.role !== "asBuilt" && (frame === undefined || f.frame === `${page}/${frame}`),
  );
}

/** The frame of a spot: `page/frame/state`, or `page/frame` and `page` for the first one there. */
export function frameAt(placement: Placement, spot: string): PlacedFrame | null {
  return placement.frameBySpot.get(spot) ?? originalsOf(placement, spot)[0] ?? null;
}

/** Where to fly for a spot: a state's frame, all states of `page/frame`, or the whole column of `page`. */
export function rectOfSpot(placement: Placement, spot: string): Rect | null {
  const design = placement.designByKey.get(spot);
  if (design) return rectOf(design);
  if (spot.split("/").length === 2) return boundsOf(originalsOf(placement, spot));
  const frame = frameAt(placement, spot);
  return frame && rectOf(frame);
}

/** The column of a design, by its key: from its first frame to its last. */
export function rectOfDesign(placement: Placement, design: string): Rect | null {
  const found = placement.designByKey.get(design);
  return found ? rectOf(found) : null;
}

/** A band by its key, as wide as the sheet. */
export function rectOfBand(placement: Placement, band: string): Rect | null {
  const found = placement.bandByKey.get(band);
  return found ? rectOf(found) : null;
}

/** Where Screens of the Book opens. */
export function firstBuiltBand({ bands }: Placement): PlacedBand | null {
  return bands.find((b) => b.kind === "built") ?? null;
}

/** The band at a height; between two bands the one above, before the first one the first. */
export function bandAt({ bands }: Placement, y: number): PlacedBand | null {
  return bands[Math.max(0, firstOf(bands.length, (n) => bands[n]!.y > y) - 1)] ?? null;
}

/** The design at a height, the nearest to `x` of those beside each other; between two lines the one that comes. */
export function designAt({ lines, designByKey }: Placement, y: number, x = 0): PlacedDesign | null {
  const line =
    lines[
      Math.min(
        lines.length - 1,
        firstOf(lines.length, (n) => lines[n]!.bottom > y),
      )
    ];
  let [best, least]: [PlacedDesign | null, number] = [null, Infinity];
  for (const key of line?.designs ?? []) {
    const design = designByKey.get(key)!;
    const far = outside(x, design.x, design.width);
    if (far < least) [best, least] = [design, far];
  }
  return best;
}
