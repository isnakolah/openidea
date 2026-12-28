/** What the design book says, arranged for the views. */
import { t } from "@/platform/i18n";
import type {
  DesignBook,
  DesignChoice,
  DesignComment,
  DesignEntry,
  DesignFrame,
  DesignFrameState,
  DesignGroup,
  DesignKind,
  DesignPage,
  DesignShelf,
  DesignVersion,
} from "@/platform/ipc";
import { boundsOf, type Point, type Rect } from "./viewport";

/** The page that lays out the whole book; comments on an entry are kept under it. */
export const WHOLE_BOOK = "book";

export const KINDS: readonly { kind: DesignKind; title: string; icon: string; group: "Foundations" | "Parts" }[] = [
  { kind: "colour", title: "Colours", icon: "eyedropper", group: "Foundations" },
  {
    kind: "type",
    get title() {
      return t("factory.design.type");
    },
    icon: "text-lines",
    group: "Foundations",
  },
  { kind: "spacing", title: "Spacing", icon: "align-left", group: "Foundations" },
  { kind: "component", title: "Components", icon: "module-outline", group: "Parts" },
  { kind: "screen", title: "Screens", icon: "mobile", group: "Parts" },
  { kind: "asset", title: "Assets", icon: "image", group: "Parts" },
];

export const kindOf = (kind: DesignKind) => KINDS.find((k) => k.kind === kind)!;

export const entriesOf = (book: DesignBook, kind?: DesignKind): DesignEntry[] =>
  book.entries.filter((e) => e.state !== "retired" && (kind === undefined || e.kind === kind));

export function findEntries(book: DesignBook, query: string): DesignEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return book.entries.filter((e) => {
    const text = `${e.name} ${e.value ?? ""} ${e.path ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Entries drawn with this one. */
export const usersOf = (book: DesignBook, id: string) => book.entries.filter((e) => e.uses.includes(id));

/** Its parts, by kind; ids the book no longer has are left out. */
export function partsOf(book: DesignBook, entry: DesignEntry): { kind: DesignKind; entries: DesignEntry[] }[] {
  const uses = new Set(entry.uses);
  const used = book.entries.filter((e) => uses.has(e.id));
  return (["component", "screen", "colour", "type", "spacing", "asset"] as const)
    .map((kind) => ({ kind, entries: used.filter((e) => e.kind === kind) }))
    .filter((g) => g.entries.length > 0);
}

const newestFirst = (a: DesignVersion, b: DesignVersion) => b.atMs - a.atMs;

/** What this computer kept of an entry, newest first: the first one is how it is now. */
export const versionsOf = (entry: DesignEntry): DesignVersion[] => [...entry.versions].sort(newestFirst);

/** The versions before the one in use, newest first. */
export const earlierVersions = (entry: DesignEntry): DesignVersion[] => versionsOf(entry).slice(1);

/** What the entry looked like before `atMs` (a comment, say), else before its last change. */
export const versionBefore = (entry: DesignEntry, atMs?: number): DesignVersion | undefined =>
  versionAt(earlierVersions(entry), atMs);

/** Of versions with the newest first, the one that was there at `atMs`; without a time the newest. */
export const versionAt = (versions: readonly DesignVersion[], atMs?: number | null): DesignVersion | undefined =>
  (atMs == null ? undefined : versions.find((v) => v.atMs <= atMs)) ?? versions[0];

/** "A or B", "A, B or C": the letters joined by the locale's own word. */
export const lettersOf = (choice: DesignChoice, join: (first: string, last: string) => string) => {
  const letters = choice.options.map((o) => o.letter);
  const last = letters.pop();
  return last === undefined ? "" : letters.length ? join(letters.join(", "), last) : last;
};

// ---------------------------------------------------------------------------
// Shelves, groups and states

export const pagesOn = (book: DesignBook, shelf: DesignShelf) => book.pages.filter((p) => p.shelf === shelf);

export interface PageGroup {
  /** `null` for the pages without a group. */
  group: DesignGroup | null;
  pages: DesignPage[];
}

/** A shelf's pages by group, in the book's order; those without a group come last. A group of Built without pages is left out. */
export function groupsOn(book: DesignBook, shelf: DesignShelf): PageGroup[] {
  const pages = pagesOn(book, shelf);
  const known = new Set(book.groups.map((g) => g.id));
  const groups: PageGroup[] = book.groups
    .map((group) => ({ group, pages: pages.filter((p) => p.group === group.id) }))
    .filter((g) => g.pages.length > 0 || shelf === "next");
  const rest = pages.filter((p) => p.group === null || !known.has(p.group));
  return rest.length ? [...groups, { group: null, pages: rest }] : groups;
}

/** Whether a page can be changed here at all: only the capture changes Built, and a file nobody can read is left alone. */
export const isEditable = (page: Pick<DesignPage, "shelf" | "problem"> | undefined) =>
  page?.shelf === "next" && page.problem === null;

/** The state shown: the one picked, else the first. A frame whose file can't be read has none. */
export const stateOf = (frame: DesignFrame, picked?: string | null): DesignFrameState | undefined =>
  frame.states.find((s) => s.id === picked) ?? frame.states[0];

/** The name of a state in the whole book: `page/frame/state`. */
export const spotOf = (frame: Pick<DesignFrame, "id">, state: Pick<DesignFrameState, "id"> | undefined) =>
  state ? `${frame.id}/${state.id}` : frame.id;

/** The frame and the state a spot names; `page/frame` means its first state. */
export function atSpot(book: DesignBook, spot: string) {
  const [page, name, id] = spot.split("/");
  const frame = book.frames.find((f) => f.id === `${page}/${name}`);
  return frame && { frame, state: stateOf(frame, id) };
}

/** A state's own size, else its frame's. */
export const sizeOf = (frame: DesignFrame, state: DesignFrameState | undefined) => ({
  width: state?.width ?? frame.width,
  height: state?.height ?? frame.height,
});

/** The Built frame a proposal will be: as said, else the one it was copied from, else one of its own name. */
export const screenOf = (frame: DesignFrame): string =>
  frame.becomes ?? frame.states[0]?.from?.split("/").slice(0, 2).join("/") ?? frame.id;

/** Pages and frames whose titles have every word of `query`, over both shelves. */
export function findPages(book: DesignBook, query: string): { page: DesignPage; frames: DesignFrame[] }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (title: string) => words.every((w) => title.toLowerCase().includes(w));
  return book.pages
    .map((page) => ({ page, frames: book.frames.filter((f) => f.page === page.id && has(f.title)) }))
    .filter(({ page, frames }) => frames.length > 0 || has(page.title));
}

export const isToChoose = (page: DesignPage) => page.choice?.state === "open";

/** A page's frames on its canvas: once an option is chosen, the others stay in the history. */
export const framesOn = (book: DesignBook, page: DesignPage | undefined): DesignFrame[] =>
  book.frames.filter(
    (f) =>
      f.page === page?.id && (f.option === null || page.choice?.state !== "chosen" || f.option === page.choice.chosen),
  );

export const commentsOn = (book: DesignBook, page: string) => book.comments.filter((c) => c.page === page);
export const isOpen = (c: DesignComment) => c.state !== "resolved";

/** Those being worked on first, then waiting ones, then resolved ones; the newest first in each. */
const ORDER = { drawing: 0, open: 1, changed: 2, resolved: 3 } as const;
export const byState = (a: DesignComment, b: DesignComment) => ORDER[a.state] - ORDER[b.state] || b.number - a.number;

/** The open comment after (or before) `current`, in the order of their numbers. */
export function stepComment(
  comments: readonly DesignComment[],
  current: string | null,
  by: 1 | -1,
): DesignComment | undefined {
  const open = comments.filter(isOpen).sort((a, b) => a.number - b.number);
  if (!open.length) return undefined;
  const at = open.findIndex((c) => c.id === current);
  return at < 0 ? open.at(by > 0 ? 0 : -1) : open[(at + by + open.length) % open.length];
}

/** Whether the person may move or change the frame: one hand per frame. */
export const isHeldByOther = (frame: Pick<DesignFrame, "holder">) => frame.holder !== null && frame.holder !== "You";

const WEIGHTS: Record<string, string> = {
  "300": "light",
  "400": "regular",
  "500": "medium",
  "600": "semibold",
  "700": "bold",
};

// ---------------------------------------------------------------------------
// Tokens

/** The words of `fontSize-body` or `font-size_body`. */
const wordsOf = (name: string): string[] =>
  name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\d]+/u)
    .filter(Boolean);

const hasWord = (entry: DesignEntry, words: readonly string[]) => wordsOf(entry.name).some((w) => words.includes(w));

/** A length in pixels, `rem` and `em` at 16; of a `clamp()` its largest. `null` for anything else. */
export function pixelsOf(value: string | null): number | null {
  const text = value?.trim() ?? "";
  const one = /^-?(?:\d*\.)?\d+(?:px|rem|em)$/;
  if (!one.test(text) && !text.startsWith("clamp(")) return null;
  const all = [...text.matchAll(/(-?(?:\d*\.)?\d+)(px|rem|em)\b/g)].map(
    ([, n, unit]) => Number(n) * (unit === "px" ? 1 : 16),
  );
  return all.length ? Math.max(...all) : null;
}

export type TypePart = "family" | "size" | "weight" | "lineHeight" | "style";

export interface TypeFacts {
  part: TypePart;
  /** Of a size or a style. */
  px?: number;
  /** Of a weight or a style, 1 to 1000. */
  weight?: number;
  /** Of a line height or a style, as it is written. */
  line?: string;
}

const WHOLE =
  /^((?:(?:normal|bold|italic|oblique|small-caps|\d{1,4})\s+)*)((?:\d*\.)?\d+(?:px|rem|em))(?:\/(\S+))?\s+\S/;
const weightOf = (text: string) => (text === "bold" ? 700 : text === "normal" ? 400 : Number(text));

/** What an entry of the typography is. The host took it by the same rules, so what is left is a family. */
export function typeOf(entry: DesignEntry): TypeFacts {
  const value = entry.value?.trim() ?? "";
  const whole = WHOLE.exec(value);
  if (whole) {
    const weight = /(?:^|\s)(\d{1,4}|bold)(?=\s)/.exec(whole[1]!)?.[1];
    return { part: "style", px: pixelsOf(whole[2]!)!, weight: weightOf(weight ?? "normal"), line: whole[3] };
  }
  const has = (...words: string[]) => hasWord(entry, words);
  const isLine = has("leading", "lh") || (has("line") && has("height"));
  if (isLine && /^[\d.]+(?:px|rem|em)?$/.test(value)) return { part: "lineHeight", line: value };
  if (/^(?:normal|bold|\d{1,4})$/.test(value)) return { part: "weight", weight: weightOf(value) };
  const px = pixelsOf(value);
  return px === null ? { part: "family" } : { part: "size", px };
}

/** "semibold", and the number itself where it has no name. */
export const weightWord = (weight: number): string => WEIGHTS[String(weight)] ?? String(weight);

export interface Place {
  path: string;
  /** From 1; `null` where it is not known. */
  line: number | null;
  /** "tokens.css:17" */
  short: string;
}

type Lines = DesignBook["tokenLines"];

export function placeOf(entry: DesignEntry, lines: Lines): Place | null {
  if (!entry.path) return null;
  const line = lines?.[entry.id] ?? null;
  const name = entry.path.split("/").pop()!;
  return { path: entry.path, line, short: line === null ? name : `${name}:${line}` };
}

/** In the order of their files. Those without a line stay before them as they are. */
export function inFileOrder(entries: readonly DesignEntry[], lines: Lines): DesignEntry[] {
  const line = (e: DesignEntry) => lines?.[e.id] ?? 0;
  const file = (e: DesignEntry) => (line(e) ? (e.path ?? "") : "");
  return [...entries].sort((a, b) => (file(a) === file(b) ? line(a) - line(b) : file(a) < file(b) ? -1 : 1));
}

const TYPE_GROUPS: readonly { part: TypePart; title: string }[] = [
  { part: "family", title: "Families" },
  { part: "size", title: "Sizes" },
  { part: "weight", title: "Weights" },
  { part: "lineHeight", title: "Line heights" },
  { part: "style", title: "Styles" },
];

/** A line height as a share of the text it is shown with. */
const tightness = (line = "") => {
  const px = pixelsOf(line);
  return px === null ? Number(line) : px / 13;
};

/** Families, sizes, weights, line heights and whole styles, each in the order it is read in. */
export function typeGroups(entries: readonly DesignEntry[], lines: Lines) {
  const all = inFileOrder(entries, lines).map((entry) => ({ entry, facts: typeOf(entry) }));
  const order = (a: TypeFacts, b: TypeFacts) => {
    if (a.part === "weight") return a.weight! - b.weight!;
    if (a.part === "lineHeight") return tightness(a.line) - tightness(b.line);
    return (b.px ?? 0) - (a.px ?? 0);
  };
  return TYPE_GROUPS.map(({ part, title }) => ({
    part,
    title,
    entries: all
      .filter((e) => e.facts.part === part)
      .sort((a, b) => order(a.facts, b.facts))
      .map((e) => e.entry),
  })).filter((g) => g.entries.length > 0);
}

export const isCorner = (entry: DesignEntry) => hasWord(entry, ["radius", "rounded"]);

/** Distances, corners and sizes, the smallest first. */
export function spacingGroups(entries: readonly DesignEntry[]) {
  const titleOf = (e: DesignEntry) => (isCorner(e) ? "Corners" : hasWord(e, ["size"]) ? "Sizes" : "Spacing");
  const sorted = [...entries].sort((a, b) => (pixelsOf(a.value) ?? 0) - (pixelsOf(b.value) ?? 0));
  return (["Spacing", "Corners", "Sizes"] as const)
    .map((title) => ({ title, entries: sorted.filter((e) => titleOf(e) === title) }))
    .filter((g) => g.entries.length > 0);
}

/** The first typeface of a list, without its quotes. */
export const firstFamily = (value: string | null): string =>
  (
    /^\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/
      .exec(value ?? "")
      ?.slice(1)
      .find((name) => name !== undefined) ?? ""
  ).trim();

export const isGenericFamily = (family: string) =>
  /^(?:(?:ui-)?(?:serif|sans-serif|monospace|rounded)|system-ui|cursive|fantasy|math|emoji|-apple-system|blinkmacsystemfont)$/i.test(
    family,
  );

/** The family the project sets its text in; `null` when it names none. */
export function textFamilyOf(book: DesignBook): string | null {
  const families = inFileOrder(entriesOf(book, "type"), book.tokenLines).filter((e) => typeOf(e).part === "family");
  const isMono = (e: DesignEntry) => hasWord(e, ["mono", "code"]) || /mono/i.test(e.value ?? "");
  const said = families.find((e) => hasWord(e, ["text", "body", "ui", "sans", "base"]));
  return (said ?? families.find((e) => !isMono(e)))?.value ?? null;
}

/** What type is shown with: the names of the built screens, else `project`. */
export function specimensOf(book: DesignBook, project: string): string[] {
  const parts = new Set(book.entries.filter((e) => e.kind !== "screen" && e.frame).map((e) => e.frame));
  const pages = groupsOn(book, "built").flatMap((g) => g.pages);
  const titles = pages.flatMap((p) => book.frames.filter((f) => f.page === p.id && !parts.has(f.id)));
  return titles.length ? titles.map((f) => f.title) : [project];
}

// ---------------------------------------------------------------------------
// The whole book on one canvas

export interface BookItem extends Rect {
  entry: DesignEntry;
  /** The frame's size before it was drawn smaller. */
  natural?: { width: number; height: number };
}
export interface BookSection extends Point {
  kind: DesignKind;
  items: BookItem[];
  /** The card behind entries that share one. */
  card?: Rect;
}

const LEFT = 32;
const TOP = 26;
const HEADING = 24;
const RIGHT = 848;
const CARD = 248;
const PAD = 12;
const SECTION_GAP = 40;

/** Colours and screens on the left; type, spacing, components and assets beside them. */
export function layOutBook(book: DesignBook): BookSection[] {
  const frames = new Map(book.frames.map((f) => [f.id, f]));
  const of = (kind: DesignKind) => entriesOf(book, kind);
  const out: BookSection[] = [];

  const colours = of("colour");
  let y = TOP;
  if (colours.length) {
    const items = colours.map((entry, i) => ({
      entry,
      x: LEFT + (i % 9) * 85,
      y: y + HEADING + Math.floor(i / 9) * 92,
      width: 75,
      height: 56,
    }));
    out.push({ kind: "colour", x: LEFT, y, items });
    // Room under a row of colours for the question on one of them.
    y = Math.max(276, y + HEADING + Math.ceil(colours.length / 9) * 92 + SECTION_GAP);
  }
  const screens = of("screen");
  if (screens.length)
    out.push({
      kind: "screen",
      x: LEFT,
      y,
      items: screens.map((entry, i) => {
        const f = entry.frame ? frames.get(entry.frame) : undefined;
        return {
          entry,
          x: LEFT + (i % 4) * 198,
          y: y + HEADING + Math.floor(i / 4) * 306,
          width: 180,
          height: 262,
          ...(f ? { natural: { width: f.width, height: f.height } } : {}),
        };
      }),
    });

  let ry = TOP;
  const stack = (kind: DesignKind, sizes: (entry: DesignEntry) => { width: number; height: number }) => {
    const entries = of(kind);
    if (!entries.length) return;
    const inner = CARD - 2 * PAD;
    let x = RIGHT + PAD;
    let at = ry + HEADING + 10;
    let row = 0;
    const items = entries.map((entry) => {
      const natural = sizes(entry);
      const width = Math.min(inner, natural.width);
      const height = natural.height * (width / natural.width);
      if (x > RIGHT + PAD && x + width > RIGHT + PAD + inner + 0.5) {
        x = RIGHT + PAD;
        at += row + 8;
        row = 0;
      }
      const item: BookItem = { entry, x, y: at, width, height, natural };
      x += width + 8;
      row = Math.max(row, height);
      return item;
    });
    const bottom = at + row + 10;
    out.push({
      kind,
      x: RIGHT,
      y: ry,
      items,
      card: { x: RIGHT, y: ry + HEADING, width: CARD, height: bottom - ry - HEADING },
    });
    ry = bottom + SECTION_GAP;
  };
  const inner = CARD - 2 * PAD;
  stack("type", (e) => ({ width: inner, height: Math.max(16, Math.round(Math.min(typeOf(e).px ?? 12, 48) * 1.35)) }));
  stack("spacing", () => ({ width: inner, height: 18 }));
  stack("component", (e) => frames.get(e.frame ?? "") ?? { width: inner, height: 32 });
  stack("asset", (e) => frames.get(e.frame ?? "") ?? { width: 69, height: 56 });
  return out;
}

// ---------------------------------------------------------------------------
// Options side by side

export interface OptionGroup extends Rect {
  letter: string;
  frames: (DesignFrame & Rect)[];
}

const OPTION_TOP = 98;
const OPTION_GAP = 56;

/** Each option's frames as they lie to each other, the options beside each other or in one place. */
export function layOutOptions(
  book: DesignBook,
  page: DesignPage,
  onePlace = false,
  shown: Readonly<Record<string, string>> = {},
): OptionGroup[] {
  let x = LEFT;
  return (page.choice?.options ?? []).map(({ letter }) => {
    const frames = book.frames
      .filter((f) => f.page === page.id && f.option === letter)
      .map((f) => ({ ...f, ...sizeOf(f, stateOf(f, shown[f.id])) }));
    const area = boundsOf(frames) ?? { x: 0, y: 0, width: 320, height: 200 };
    const group: OptionGroup = {
      letter,
      x,
      y: OPTION_TOP,
      width: area.width,
      height: area.height,
      frames: frames.map((f) => ({ ...f, x: x + f.x - area.x, y: OPTION_TOP + f.y - area.y })),
    };
    if (!onePlace) x += area.width + OPTION_GAP;
    return group;
  });
}

/** A built screen, or a state of it, as a person knows it: by its titles. A name that is not known stays. */
export function nameOfScreen(book: DesignBook, spot: string): string {
  const [page, name, state] = spot.split("/");
  const id = `${page}/${name}`;
  const of = book.screens?.find((s) => s.id === id) ?? book.frames.find((f) => f.id === id);
  if (!of) return spot;
  const states: readonly { id: string; title: string }[] = of.states;
  const shown = states.length > 1 ? states.find((s) => s.id === state)?.title : undefined;
  return shown ? `${of.title}, ${shown}` : of.title;
}
