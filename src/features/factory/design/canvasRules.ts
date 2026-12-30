/** What the design canvas shows and where it may be looked at from: every rule that needs no screen. */
import type { CanvasPlace, CanvasTop, ExactView } from "./canvasApi";
import {
  ABOVE_PAGE,
  bandAt,
  designAt,
  designsIn,
  firstBuiltBand,
  frameAt,
  framesIn,
  nearestFrame,
  rectOfBand,
  rectOfDesign,
  rectOfSpot,
  type PlacedBand,
  type PlacedDesign,
  type PlacedFrame,
  type PlacedRun,
  type PlacedTitle,
  type Placement,
} from "./place";
import {
  boundsOf,
  clampZoom,
  drawnArea,
  intersects,
  panBy,
  reveal,
  toCanvas,
  toScreen,
  zoomAt,
  type Point,
  type Rect,
  type Size,
  type View,
} from "./viewport";

/** What stands around the sheet, in pixels of the screen. */
export interface Around {
  /** The height of the strip with the band's name. */
  bar: number;
  /** The tools under the last line. */
  bottom: number;
  side: number;
}
export const LARGE: Around = { bar: 32, bottom: 64, side: 32 };
export const SMALL: Around = { bar: 0, bottom: 28, side: 14 };

/** Documents drawn at once, on all canvases together. */
export const MOST_LIVE = 24;
/** Under this zoom nobody can read a drawing. */
export const LEAST_LIVE_ZOOM = 0.12;
/** Frames in the page at once, on one canvas. */
const MOST_FRAMES = 400;
/** How long a frame is looked at before it counts, and how wide it is then. */
export const LOOK_MS = 2000;
export const LOOK_WIDTH = 200;
/** How far over its first frame a line's name begins, and how high it is. */
export const NAME_OVER = 28;
export const NAME = 24;
/** The same of a band's title, with the story between the two. */
const BAND_OVER = 84;
/** The title of a part or a row, between the two. */
export const TITLE = 26;
/** Lines lower than this have their names beside the sheet. */
const LOW_LINE = 90;
const BESIDE_ROOM = 140;
const BESIDE_WIDTH = 340;
const BESIDE_LINE = 17;
const NAME_ROOM = 44;
const NAME_LEAST = 96;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const middleOf = (screen: Size): Point => ({ x: screen.width / 2, y: screen.height / 2 });

export const onScreen = (view: View, r: Rect): Rect => ({
  ...toScreen(view, r),
  width: r.width * view.zoom,
  height: r.height * view.zoom,
});

// ---------------------------------------------------------------------------
// What is worked out once for a placement

interface Facts {
  /** The usual height of a line of states. */
  line: number;
  /** How many titles stand between a band's own and its first line. */
  titles: ReadonlyMap<string, number>;
}
const known = new WeakMap<Placement, Facts>();

function factsOf(p: Placement): Facts {
  let facts = known.get(p);
  if (!facts) {
    const heights = p.designs
      .flatMap((d) => d.stacks.flatMap((s) => s.runs.map((r) => p.frameByKey.get(r.key)!.height)))
      .sort((a, b) => a - b);
    const titles = new Map<string, number>();
    for (const band of p.bands) {
      const over = p.titles.filter((t) => t.band === band.key && t.y < band.y);
      titles.set(band.key, new Set(over.map((t) => t.of)).size);
    }
    facts = { line: heights[heights.length >> 1] ?? Infinity, titles };
    known.set(p, facts);
  }
  return facts;
}

export const runOf = (p: Placement, frame: PlacedFrame): PlacedRun | undefined =>
  p.designByKey
    .get(frame.design)
    ?.stacks.find((s) => s.key === frame.stack)
    ?.runs.find((r) => r.frames.includes(frame.key));

/** The frames of a run that stand beside each other: it goes on under them when it is wider than the sheet. */
const lineOf = (p: Placement, frame: PlacedFrame): Rect => {
  const beside = (runOf(p, frame)?.frames ?? []).map((key) => p.frameByKey.get(key)!).filter((f) => f.y === frame.y);
  return boundsOf(beside) ?? frame;
};

// ---------------------------------------------------------------------------
// The sheet and its edges

/** The zoom at which the sheet is as wide as the view. */
export const widthZoom = (p: Placement, screen: Size, { side }: Around) =>
  clamp((screen.width - 2 * side) / p.width, clampZoom(0), 1);

const fits = (p: Placement, zoom: number, screen: Size, { side }: Around) =>
  p.width * zoom + 2 * side <= screen.width + 1;

/** Whether the names stand beside the sheet: its lines are too low for names between them, and there is room. */
export const namesBeside = (p: Placement, zoom: number, screen: Size, around: Around) =>
  factsOf(p).line * zoom < LOW_LINE && screen.width - p.width * zoom - around.side >= BESIDE_ROOM;

type Range = readonly [from: number, to: number];

/** From where to where the view may be moved at a zoom. */
function rangeOf(p: Placement, zoom: number, screen: Size, around: Around): { x: Range; y: Range } {
  const width = p.width * zoom;
  const height = p.height * zoom + around.bottom;
  const middle = (screen.width - width) / 2;
  const left = namesBeside(p, zoom, screen, around)
    ? Math.max(middle, Math.min(BESIDE_WIDTH, screen.width - around.side - width))
    : middle;
  return {
    x: fits(p, zoom, screen, around) ? [left, left] : [screen.width - width - around.side, around.side],
    y: [Math.min(0, screen.height - height), 0],
  };
}

/**
 * The view, stopped at the edges of the sheet. `from` is the view before it: one that was flown past an edge,
 * to have a frame in the middle, does not jump back when it is moved.
 */
export function clampView(view: View, p: Placement, screen: Size, around: Around, from?: View): View {
  const range = rangeOf(p, view.zoom, screen, around);
  let [left, right] = range.x;
  let [top, bottom] = range.y;
  if (from) {
    const was = rangeOf(p, from.zoom, screen, around);
    const share = Math.min(1, view.zoom / from.zoom);
    if (!fits(p, view.zoom, screen, around)) {
      left -= Math.max(0, was.x[0] - from.x) * share;
      right += Math.max(0, from.x - was.x[1]) * share;
    }
    top -= Math.max(0, was.y[0] - from.y) * share;
    bottom += Math.max(0, from.y - was.y[1]) * share;
  }
  return { zoom: view.zoom, x: clamp(view.x, left, right), y: clamp(view.y, top, bottom) };
}

/** One step of the wheel. While the sheet fits the view its sideways part is dropped. */
export const scrolled = (view: View, p: Placement, screen: Size, around: Around, dx: number, dy: number): View =>
  clampView(panBy(view, fits(p, view.zoom, screen, around) ? 0 : dx, dy), p, screen, around, view);

export const zoomed = (view: View, p: Placement, screen: Size, around: Around, zoom: number, at: Point): View =>
  clampView(zoomAt(view, zoom, at), p, screen, around, view);

/** The top of the book, the sheet as wide as the view. */
export const topView = (p: Placement, screen: Size, around: Around): View =>
  clampView({ x: 0, y: 0, zoom: widthZoom(p, screen, around) }, p, screen, around);

/** The sheet as wide as the view, with the same line at the top. */
export function fitWidth(view: View, p: Placement, screen: Size, around: Around): View {
  const zoom = widthZoom(p, screen, around);
  return clampView({ x: 0, y: view.y * (zoom / view.zoom), zoom }, p, screen, around);
}

/** The window has another size: a sheet that filled it fills it again, anything else stays where it is. */
export function resized(view: View, p: Placement, before: Size, screen: Size, around: Around): View {
  const filled = Math.abs(view.zoom - widthZoom(p, before, around)) < 0.0005;
  return filled ? fitWidth(view, p, screen, around) : clampView(view, p, screen, around, view);
}

/** How far down the view is, and how much of all it shows, both 0 to 1; `null` when all of it is there. */
export function scrollShare(view: View, p: Placement, screen: Size, around: Around, axis: "x" | "y") {
  const room = axis === "x" ? screen.width : screen.height;
  const [low, high] = rangeOf(p, view.zoom, screen, around)[axis];
  if (room <= 0 || high - low < 1) return null;
  const size = room / (room + high - low);
  return { size, at: clamp((high - view[axis]) / (high - low), 0, 1) * (1 - size), length: room + high - low };
}

// ---------------------------------------------------------------------------
// Places

/** What is looked at, whatever the size of the window. */
export function exactOf(p: Placement, view: View, screen: Size): ExactView | null {
  const at = toCanvas(view, middleOf(screen));
  const frame = nearestFrame(p, at);
  return frame && { frame: frame.key, offset: { x: at.x - frame.x, y: at.y - frame.y }, zoom: view.zoom };
}

/** `null` when its frame is gone. */
export function viewOf(p: Placement, { frame, offset, zoom }: ExactView, screen: Size): View | null {
  const on = p.frameByKey.get(frame);
  if (!on) return null;
  const at = clampZoom(zoom);
  return {
    zoom: at,
    x: screen.width / 2 - (on.x + offset.x) * at,
    y: screen.height / 2 - (on.y + offset.y) * at,
  };
}

/** The book changed: the frame nearest to the middle that is still there stays where it is on the screen. */
export function keptView(view: View, before: Placement, after: Placement, screen: Size): View {
  const at = toCanvas(view, middleOf(screen));
  const nearest = nearestFrame(before, at);
  const others = framesIn(before, drawnArea(view, screen, 0)).sort((a, b) => farOf(a, at) - farOf(b, at));
  const was = [...(nearest ? [nearest] : []), ...others].find((f) => after.frameByKey.has(f.key));
  if (!was) return view;
  const is = after.frameByKey.get(was.key)!;
  return panBy(view, (was.x - is.x) * view.zoom, (was.y - is.y) * view.zoom);
}

const farOf = (r: Rect, at: Point) => Math.hypot(r.x + r.width / 2 - at.x, r.y + r.height / 2 - at.y);

/**
 * All of `area` in the middle, never above 100 %. What would be smaller than the sheet at the width of the view
 * is not made smaller than that: its top is shown.
 */
export function fitArea(area: Rect, p: Placement, screen: Size, around: Around): View {
  const top = around.bar + NAME_OVER + 16;
  const [width, height] = [screen.width - 2 * around.side, screen.height - top - around.bottom];
  const least = Math.min(1, widthZoom(p, screen, around));
  const zoom = clamp(Math.min(width / Math.max(1, area.width), height / Math.max(1, area.height)), least, 1);
  const [w, h] = [area.width * zoom, area.height * zoom];
  return {
    zoom,
    x: (w <= width ? (screen.width - w) / 2 : around.side) - area.x * zoom,
    y: top + (h <= height ? (height - h) / 2 : 0) - area.y * zoom,
  };
}

/** An opened frame: with the others of its line when all fit at 100 %, else alone. */
export function openedView(frame: PlacedFrame, p: Placement, screen: Size, around: Around): View {
  const line = fitArea(lineOf(p, frame), p, screen, around);
  return line.zoom === 1 ? line : fitAll(frame, screen, around);
}

function fitAll(area: Rect, screen: Size, around: Around): View {
  const top = around.bar + NAME_OVER + 16;
  const [width, height] = [screen.width - 2 * around.side, screen.height - top - around.bottom];
  const zoom = clampZoom(Math.min(width / Math.max(1, area.width), height / Math.max(1, area.height), 1));
  return {
    zoom,
    x: (screen.width - area.width * zoom) / 2 - area.x * zoom,
    y: top + (height - area.height * zoom) / 2 - area.y * zoom,
  };
}

/** A small window at a frame: its line as high as the window, from the left; further on when the frame is. */
export function windowView(frame: PlacedFrame, p: Placement, screen: Size, around: Around): View {
  const line = lineOf(p, frame);
  const top = around.bar + NAME_OVER + 8;
  const zoom = clampZoom(Math.min(1, (screen.height - top - around.bottom) / Math.max(1, line.height)));
  const room = (screen.width - 2 * around.side) / zoom;
  const from = frame.x + Math.min(frame.width, room) > line.x + room ? frame.x : line.x;
  return { zoom, x: around.side - from * zoom, y: top - line.y * zoom };
}

/** The frame a design is known by: what it becomes, before the built screen that is shown again over it. */
export function firstOf(p: Placement, design: PlacedDesign): PlacedFrame | null {
  const frames = design.frames.map((key) => p.frameByKey.get(key)!);
  return (
    frames.find((f) => f.again === null && f.role !== "asBuilt" && f.chosen !== false) ??
    frames.find((f) => f.again === null) ??
    frames[0] ??
    null
  );
}

/** What stands at a place: where to look, and the frame that is chosen there. `null` when it is gone. */
export function targetOf(p: Placement, place: CanvasPlace): { area: Rect | null; frame: PlacedFrame | null } | null {
  switch (place.at) {
    case "top":
      return { area: null, frame: null };
    case "built": {
      const band = firstBuiltBand(p);
      return band && { area: band, frame: null };
    }
    case "band": {
      const area = rectOfBand(p, place.band);
      return area && { area, frame: null };
    }
    case "design": {
      const area = rectOfDesign(p, place.design);
      const design = p.designByKey.get(place.design);
      return area && design ? { area, frame: firstOf(p, design) } : null;
    }
    case "spot": {
      const own = p.frameByKey.get(place.spot);
      const frame = own ?? frameAt(p, place.spot);
      const area = own ?? rectOfSpot(p, place.spot);
      return frame && area && { area, frame };
    }
    case "view": {
      const frame = p.frameByKey.get(place.view.frame);
      return frame ? { area: frame, frame } : null;
    }
  }
}

/** Where to look from for a place; `null` when it is gone. */
export function viewAt(p: Placement, place: CanvasPlace, screen: Size, around: Around, small: boolean): View | null {
  if (place.at === "view") return viewOf(p, place.view, screen);
  const target = targetOf(p, place);
  if (!target) return null;
  if (!target.area) return topView(p, screen, around);
  if (place.at === "band" || place.at === "built") {
    const band = p.bandByKey.get(place.at === "band" ? place.band : firstBuiltBand(p)!.key)!;
    const design = small ? p.designs.find((d) => d.band === band.key) : undefined;
    const frame = design && firstOf(p, design);
    if (frame) return windowView(frame, p, screen, around);
    const zoom = widthZoom(p, screen, around);
    const y = -bandTop(p, band, { x: 0, y: 0, zoom });
    return clampView({ x: 0, y, zoom }, p, screen, around);
  }
  return small && target.frame ? windowView(target.frame, p, screen, around) : fitArea(target.area, p, screen, around);
}

/** The smallest move that brings a frame, with its name, between the strip and the tools. */
export function revealed(view: View, frame: Rect, screen: Size, around: Around): View {
  const margin = Math.min(24, around.side);
  const over = Math.max(0, around.bar + NAME_OVER + 4 - margin) / view.zoom;
  const under = Math.max(0, around.bottom - margin) / view.zoom;
  const area = { ...frame, y: frame.y - over, height: frame.height + over + under };
  return reveal(view, area, screen, margin);
}

// ---------------------------------------------------------------------------
// What is in the page, and what is live

/**
 * `near` and `extra` in the order of the sheet. A frame that changed places among its siblings would be put into
 * the page anew, and the document in it would load again.
 */
export function withFrames(
  p: Placement,
  near: readonly PlacedFrame[],
  extra: readonly PlacedFrame[],
): readonly PlacedFrame[] {
  const all = new Set([...near, ...extra]);
  return all.size === near.length ? near : p.frames.filter((f) => all.has(f));
}

/** The frames in view and half a window around it in the order of the sheet, only the nearest when there are too many. */
export function framesNear(p: Placement, view: View, screen: Size): PlacedFrame[] {
  if (!screen.width || !screen.height) return [];
  const found = framesIn(p, drawnArea(view, screen));
  if (found.length <= MOST_FRAMES) return found;
  const at = toCanvas(view, middleOf(screen));
  const nearest = new Set([...found].sort((a, b) => farOf(a, at) - farOf(b, at)).slice(0, MOST_FRAMES));
  return found.filter((f) => nearest.has(f));
}

export const nearestFirst = (frames: readonly PlacedFrame[], view: View, screen: Size): PlacedFrame[] => {
  const at = toCanvas(view, middleOf(screen));
  return [...frames].sort((a, b) => farOf(a, at) - farOf(b, at));
};

export interface WantsLive {
  key: string;
  /** From the middle of its canvas, in pixels of the screen. */
  far: number;
}

/** What a canvas would like to draw live: nothing when all is too small to be read. */
export function wantsLive(frames: readonly PlacedFrame[], view: View, screen: Size): WantsLive[] {
  if (view.zoom < LEAST_LIVE_ZOOM) return [];
  const at = toCanvas(view, middleOf(screen));
  return nearestFirst(frames, view, screen)
    .slice(0, MOST_LIVE)
    .map((f) => ({ key: f.key, far: farOf(f, at) * view.zoom }));
}

/** Shares the live drawings among all canvases, by how near each is to the middle of its own. */
export function shareLive(wants: ReadonlyMap<string, readonly WantsLive[]>): Map<string, ReadonlySet<string>> {
  const all = [...wants].flatMap(([canvas, list]) => list.map((w) => ({ ...w, canvas })));
  const shared = new Map<string, Set<string>>([...wants.keys()].map((canvas) => [canvas, new Set()]));
  for (const { canvas, key } of all.sort((a, b) => a.far - b.far).slice(0, MOST_LIVE)) shared.get(canvas)!.add(key);
  return shared;
}

// ---------------------------------------------------------------------------
// The names that stay

/** The top of a band's title on the screen. */
export const bandTop = (p: Placement, band: PlacedBand, view: View): number =>
  Math.max(band.y * view.zoom - BAND_OVER - TITLE * (factsOf(p).titles.get(band.key) ?? 0), 0) + view.y;

/** The top of a part's or a row's title on the screen: right over the names of its first line. */
export function titleTop(p: Placement, title: PlacedTitle, view: View): number {
  const end = title.y + title.height;
  if (title.of === "row") return end * view.zoom + view.y - NAME_OVER - TITLE;
  const rows = p.titles.some((t) => t.of === "row" && t.band === title.band && t.y === end);
  return (end + ABOVE_PAGE * (rows ? 2 : 1)) * view.zoom + view.y - NAME_OVER - TITLE * (rows ? 2 : 1);
}

interface HeldBand {
  band: PlacedBand;
  /** 0, or less while the next band's title pushes it out. */
  y: number;
}

/** The band whose title has passed the top edge and whose designs have not. */
export function heldBand(p: Placement, view: View, { bar }: Around): HeldBand | null {
  if (!bar) return null;
  const next = p.bands.findIndex((b) => bandTop(p, b, view) >= 0);
  const band = p.bands[(next < 0 ? p.bands.length : next) - 1];
  if (!band || (band.y + band.height) * view.zoom + view.y <= 0) return null;
  const y = next < 0 ? 0 : Math.min(0, bandTop(p, p.bands[next]!, view) - bar);
  return y > -bar ? { band, y } : null;
}

interface PlacedName {
  key: string;
  left: number;
  right: number;
  y: number;
}

/** Names on one line, left to right: a short column takes room that is free, and one without room has no name. */
export function fitNames<T extends PlacedName>(names: readonly T[], screen: Size): T[] {
  const shown: T[] = [];
  const sorted = [...names].sort((a, b) => a.left - b.left);
  sorted.forEach((name, i) => {
    const last = shown.at(-1);
    if (last && name.left < last.right + 6) return;
    const next = sorted[i + 1]?.left ?? Infinity;
    const wide = name.right - name.left;
    if (wide < NAME_ROOM && last && next - name.left < NAME_ROOM) return;
    const right = wide < NAME_LEAST ? Math.min(name.left + NAME_LEAST, screen.width - 8) : name.right;
    shown.push({ ...name, right: Math.max(right, name.left + NAME_ROOM) });
  });
  return shown;
}

const heldTop = ({ bar }: Around) => bar + 4;

/** The names of the designs that have passed the top edge, each over its own column until its last frame has. */
export function heldNames(p: Placement, view: View, screen: Size, around: Around): PlacedName[] {
  if (!screen.width || namesBeside(p, view.zoom, screen, around)) return [];
  const top = heldTop(around);
  const from = toCanvas(view, { x: 0, y: 0 });
  const strip = { ...from, width: screen.width / view.zoom, height: (top + NAME_OVER) / view.zoom };
  return fitNames(
    designsIn(p, strip).flatMap((d) => {
      const r = onScreen(view, d);
      const end = r.y + r.height;
      if (r.y - NAME_OVER >= top || end <= around.bar) return [];
      const left = Math.max(r.x, 8);
      return [{ key: d.key, left, right: Math.min(r.x + r.width, screen.width - 8), y: Math.min(top, end - NAME) }];
    }),
    screen,
  );
}

interface BesideNames {
  y: number;
  designs: readonly PlacedDesign[];
  /** How many more stand on the line than there is room for. */
  more: number;
}

/** The names beside the sheet, one under another and level with their line. */
export function besideNames(p: Placement, view: View, screen: Size, around: Around): BesideNames[] {
  if (!screen.width || !namesBeside(p, view.zoom, screen, around)) return [];
  const area = drawnArea(view, screen, 0);
  const shown: BesideNames[] = [];
  let free = heldTop(around);
  const first = p.lines.findIndex((l) => l.bottom > area.y);
  for (let i = Math.max(first, 0); i < p.lines.length; i++) {
    const line = p.lines[i]!;
    const designs = line.designs.map((key) => p.designByKey.get(key)!);
    const start = designs[0]!.y * view.zoom + view.y;
    if (start > screen.height) break;
    if (line.bottom * view.zoom + view.y <= around.bar) continue;
    const y = Math.max(free, start);
    const after = p.lines[i + 1];
    const next = after ? p.designByKey.get(after.designs[0]!)!.y * view.zoom + view.y : Infinity;
    // Between two bands the next one's title needs its room.
    const end = after && after.band !== line.band ? next - 30 : next;
    const room = Math.max(1, Math.floor((end - y) / BESIDE_LINE));
    shown.push({ y, designs: designs.slice(0, room), more: Math.max(0, designs.length - room) });
    free = y + Math.min(room, designs.length) * BESIDE_LINE;
  }
  return shown;
}

/** What stands at the top: for the list, which marks it. */
export function topOf(p: Placement, view: View, around: Around): CanvasTop | null {
  const at = toCanvas(view, { x: around.side + 8, y: around.bar + NAME_OVER });
  const design = designAt(p, at.y, at.x);
  const band = design ? p.bandByKey.get(design.band)! : bandAt(p, at.y);
  if (!band) return null;
  return { band: band.key, design: bandTop(p, band, view) >= 0 ? null : (design?.key ?? null) };
}

// ---------------------------------------------------------------------------
// What stands at a frame

/** Over the frame's right edge, inside the window; over the middle of a frame that is narrower than the toolbar. */
export function toolbarPlace(frame: Rect, bar: Size, screen: Size, around: Around): Point | null {
  if (!intersects(frame, { x: 0, y: 0, ...screen })) return null;
  const left = frame.width < bar.width ? frame.x + (frame.width - bar.width) / 2 : frame.x + frame.width - bar.width;
  return {
    x: Math.round(clamp(left, 8, Math.max(8, screen.width - bar.width - 8))),
    y: Math.round(clamp(frame.y - bar.height - 8, around.bar + 4, Math.max(0, screen.height - 60 - bar.height))),
  };
}

/** Beside a frame, where there is more room, as high as the view allows. */
export function besidePlace(frame: Rect, width: number, screen: Size, around: Around) {
  const right = screen.width - frame.x - frame.width;
  const left = right >= frame.x ? frame.x + frame.width + 12 : frame.x - width - 12;
  const top = around.bar + 8;
  return {
    left: Math.round(clamp(left, 8, Math.max(8, screen.width - width - 8))),
    top,
    maxHeight: Math.max(120, screen.height - top - 12),
  };
}

// ---------------------------------------------------------------------------
// What was looked at

export interface Looks {
  /** Since when each is in view. */
  since: ReadonlyMap<string, number>;
  told: ReadonlySet<string>;
}
export const NO_LOOKS: Looks = { since: new Map(), told: new Set() };

/** Names of what is in view now: `due` was looked at long enough; `wait` is how long until the next one is. */
export function lookOn(before: Looks, visible: readonly string[], now: number) {
  const since = new Map(visible.map((name) => [name, before.since.get(name) ?? now]));
  const due = visible.filter((name) => !before.told.has(name) && now - since.get(name)! >= LOOK_MS);
  const told = new Set([...visible.filter((name) => before.told.has(name)), ...due]);
  const waits = visible.filter((name) => !told.has(name)).map((name) => since.get(name)! + LOOK_MS - now);
  return { looks: { since, told } satisfies Looks, due, wait: waits.length ? Math.min(...waits) : null };
}

// ---------------------------------------------------------------------------
// The kept place

const PLACE_KEY = "openidea.factory.designPlace";

function storedPlaces(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "{}");
    return typeof kept === "object" && kept !== null ? { ...kept } : {};
  } catch {
    return {};
  }
}

type KeptPlace = ExactView & { filled: boolean };

/** Where the person was in this project; `null` the first time. */
export function keptPlace(project: string): KeptPlace | null {
  const kept = storedPlaces()[project] as Partial<KeptPlace> | null | undefined;
  const isNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  return typeof kept?.frame === "string" && isNumber(kept.zoom) && isNumber(kept.offset?.x) && isNumber(kept.offset.y)
    ? { frame: kept.frame, offset: kept.offset, zoom: kept.zoom, filled: kept.filled === true }
    : null;
}

export function keepPlace(project: string, place: KeptPlace): void {
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify({ ...storedPlaces(), [project]: place }));
  } catch {
    // Kept for this window only.
  }
}

/** The first view of the large canvas: where the person was, else the top. */
export function firstPlace(p: Placement, kept: KeptPlace | null, screen: Size, around: Around): View {
  const view = kept && viewOf(p, kept, screen);
  if (!view) return topView(p, screen, around);
  const zoom = kept.filled ? widthZoom(p, screen, around) : view.zoom;
  return clampView(viewOf(p, { ...kept, zoom }, screen)!, p, screen, around, kept.filled ? undefined : view);
}

export const isFilled = (view: View, p: Placement, screen: Size, around: Around) =>
  Math.abs(view.zoom - widthZoom(p, screen, around)) < 0.0005;
