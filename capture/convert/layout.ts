/** Turns a canvas into pages: each board is one, its canvas page their group, and notes become rows and captions. */

export interface CanvasFile {
  title?: string;
  pages?: { id: string; name: string }[];
  boards?: Record<string, CanvasBoard>;
  notes?: Record<string, CanvasNote>;
}
interface CanvasBoard {
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  page?: string;
}
interface CanvasNote {
  kind?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  text?: string;
  /** A section's title. */
  name?: string;
  page?: string;
}

/** A board that gets a frame. `title` is its own; the canvas often says more. */
export interface LaidBoard {
  name: string;
  title: string;
  size: { width: number; height: number } | null;
}

/** Boards that draw the same thing in different ways. They stand on one page, since one of them is to be chosen. */
export interface Choice {
  question: string;
  /** At most four. The first is the plan, and its board gives the page its name. */
  options: { board: string; title: string; tradeoff: string }[];
}

export interface PageLayout {
  /** The board that names the page. */
  board: string;
  title: string;
  group: string;
  choice?: { question: string; options: { letter: string; title: string; tradeoff: string }[] };
  rows: { id: string; title: string }[];
  frames: FrameLayout[];
}
export interface FrameLayout {
  board: string;
  id: string;
  title: string;
  caption?: string;
  row?: string;
  /** The letter of the option it draws. */
  option?: string;
  width: number;
  height: number;
}

export interface LayoutOptions {
  /** The group of all pages. Without it each page stands in a group named after its canvas page. */
  group?: string;
  /** What the group is about. */
  why?: string;
  choices?: Choice[];
  /** Rows, or single boards, of ideas nobody has chosen: their frames say so. */
  ideas?: string[];
}

const LETTERS = ["A", "B", "C", "D"];
export const LONGEST_NOTE = 200;
export const IDEA = "An idea nobody has chosen yet.";
const DEFAULT_SIZE = { width: 1440, height: 900 };

interface Spot {
  board: LaidBoard;
  page: string;
  x: number;
  y: number;
  width: number;
  height: number;
  says: string;
}
interface Row {
  title: string;
  spots: Spot[];
}
interface Placed {
  spot: Spot;
  row: string;
  group: string;
}
type Captions = Map<Spot, string[]>;

export function layOut(
  canvas: CanvasFile | null,
  boards: LaidBoard[],
  options: LayoutOptions = {},
): { pages: PageLayout[]; dropped: string[] } {
  const spots = boards.map((board) => spotOf(board, canvas?.boards?.[`${board.name}.dc.html`]));
  const notes = Object.values(canvas?.notes ?? {});
  const names = new Map((canvas?.pages ?? []).map(({ id, name }) => [id, name]));
  const captions: Captions = new Map();
  const dropped: string[] = [];

  const byPage = new Map<string, Spot[]>();
  for (const spot of spots) byPage.set(spot.page, [...(byPage.get(spot.page) ?? []), spot]);

  const placed: Placed[] = [];
  for (const page of [...names.keys(), ...byPage.keys()]) {
    const here = byPage.get(page);
    if (!here || !byPage.delete(page)) continue;
    const own = notes.filter((note) => (note.page ?? "") === page);
    for (const note of own.filter((note) => note.kind !== "title1" && note.kind !== "section")) {
      const text = (note.text ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (text.length >= LONGEST_NOTE) dropped.push(text);
      else {
        const nearest = here.reduce((best, spot) => (distance(note, spot) < distance(note, best) ? spot : best));
        captions.set(nearest, [...(captions.get(nearest) ?? []), text]);
      }
    }
    const group = options.group ?? names.get(page) ?? canvas?.title ?? "Boards";
    for (const row of rowsOf(own, here)) for (const spot of row.spots) placed.push({ spot, row: row.title, group });
  }

  const find = (name: string): Placed => {
    const found = placed.find(({ spot }) => spot.board.name === name);
    if (!found) throw new Error(`${name} is an option of a choice and not among the boards`);
    return found;
  };
  const pages = placed.flatMap((one): PageLayout[] => {
    const { name } = one.spot.board;
    const choice = options.choices?.find((choice) => choice.options.some(({ board }) => board === name));
    if (!choice) return [pageOf([one], undefined, options, captions)];
    const spots = choice.options.map(({ board }) => find(board));
    // The page stands where the plan's board stood.
    return spots[0] === one ? [pageOf(spots, choice, options, captions)] : [];
  });
  return { pages, dropped };
}

function spotOf(board: LaidBoard, placed: CanvasBoard | undefined): Spot {
  const size = placed ? { width: placed.w, height: placed.h } : (board.size ?? DEFAULT_SIZE);
  return {
    board,
    page: placed?.page ?? "",
    x: placed?.x ?? 0,
    // A board that is not on the canvas stands below all that are.
    y: placed?.y ?? Infinity,
    ...size,
    says: placed?.title?.trim() ?? "",
  };
}

function distance(note: CanvasNote, spot: Spot): number {
  const between = (at: number, from: number, length: number) => Math.max(from - at, 0, at - from - length);
  return Math.hypot(between(note.x, spot.x, spot.width), between(note.y, spot.y, spot.height));
}

/** A section holds the boards inside its box. A `title1` note stands over those below it, down to the next one. */
function rowsOf(notes: CanvasNote[], spots: Spot[]): Row[] {
  const sections = notes.filter((note) => note.kind === "section");
  const titles = notes.filter((note) => note.kind === "title1");
  const holds = (section: CanvasNote, { x, y }: Spot) =>
    x >= section.x && y >= section.y && x < section.x + (section.w ?? 0) && y < section.y + (section.h ?? 0);
  const over = (spot: Spot): CanvasNote | undefined =>
    sections.find((section) => holds(section, spot)) ??
    titles
      .filter((title) => Number.isFinite(spot.y) && title.y <= spot.y && title.x <= spot.x)
      .sort((one, other) => other.y - one.y || other.x - one.x)[0];

  const rows = new Map<CanvasNote | undefined, Row>();
  for (const spot of [...spots].sort((one, other) => one.y - other.y || one.x - other.x)) {
    const note = over(spot);
    const row = rows.get(note) ?? { title: (note?.name ?? note?.text ?? "").trim(), spots: [] };
    row.spots.push(spot);
    rows.set(note, row);
  }
  return [...rows.values()];
}

/** One board, or the options of one choice, with the rows they stood in on the canvas. */
function pageOf(spots: Placed[], choice: Choice | undefined, options: LayoutOptions, captions: Captions): PageLayout {
  const [first] = spots as [Placed];
  const rowIds = new Map<string, string>();
  const frameIds = new Set<string>();
  const taken = new Set<string>();
  const frames = spots.map(({ spot, row: title }, index): FrameLayout => {
    const { board } = spot;
    if (title && !rowIds.has(title)) rowIds.set(title, freeId(slug(title, "row"), taken));
    const says = [
      !choice && options.ideas?.some((idea) => idea === title || idea === board.name) ? IDEA : "",
      spot.says === board.title ? "" : spot.says,
      ...(captions.get(spot) ?? []),
      // The book has no place for a word about a group, so each of its pages says it.
      index === 0 ? (options.why ?? "") : "",
    ].filter(Boolean);
    return {
      board: board.name,
      id: freeId(slug(board.name, "frame"), frameIds),
      title: board.title || spot.says || board.name,
      ...(says.length ? { caption: says.join(" ") } : {}),
      ...(title ? { row: rowIds.get(title)! } : {}),
      ...(choice ? { option: LETTERS[index]! } : {}),
      width: spot.width,
      height: spot.height,
    };
  });
  return {
    board: first.spot.board.name,
    title: frames[0]!.title,
    group: first.group,
    rows: [...rowIds].map(([title, id]) => ({ id, title })),
    frames,
    ...(choice
      ? {
          choice: {
            question: choice.question,
            options: choice.options.map(({ title, tradeoff }, index) => ({ letter: LETTERS[index]!, title, tradeoff })),
          },
        }
      : {}),
  };
}

/** An id as `ide_design::names::slug` makes it, with `PrDocked` read as two words first. */
export function slug(title: string, otherwise: string): string {
  const id = title
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replace(/^-+|-+$/g, "");
  return id || otherwise;
}

export function freeId(wanted: string, taken: Set<string>): string {
  let id = wanted;
  for (let count = 2; taken.has(id); count++) id = `${wanted.slice(0, 60)}-${count}`;
  taken.add(id);
  return id;
}
