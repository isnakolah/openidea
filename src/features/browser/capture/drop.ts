/** What a capture saw, as the files the host takes into the design book (`crates/ide-design/src/take.rs`). */
import type { Fonts, RawDrawing, RawIcon, RawPicture, RawSheet } from "../../../../capture/inpage";
import {
  apart,
  askedTokens,
  blocks,
  forDrawing,
  inScheme,
  moduleNames,
  productNames,
  scopeKeyframes,
  together,
  tokensSheet,
  withNames,
  withoutTokens,
  withSources,
} from "../../../../capture/rules";
import type { DesignRawFile, DesignScheme, DesignScreen } from "@/platform/ipc";

/** One state as the page gave it. */
export interface Shot extends RawDrawing {
  state: string;
  title: string;
  width: number;
  height: number;
  icons: RawIcon[];
  unread: { sheets: string[]; pictures: string[] };
  sheets: RawSheet[];
  tokens: Record<string, string>;
  fonts: Fonts;
  /** Something in it still loads. */
  loading: string | null;
}

export interface Taken {
  screen: DesignScreen;
  shots: Shot[];
}

export interface Failure {
  screen: string;
  why: string;
}

export interface DropOptions {
  /** The checkout the product runs from. */
  root: string;
  scheme: DesignScheme;
  failed: readonly Failure[];
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z\d]+/g, "-")
    .replace(/^-|-$/g, "") || "row";
const pageOf = (screen: DesignScreen) => screen.id.slice(0, screen.id.indexOf("/"));

/** The order of the list: by place, then by id. */
export const inOrder = (a: DesignScreen, b: DesignScreen) =>
  (a.place ?? Infinity) - (b.place ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function pagesOf(screens: readonly DesignScreen[]) {
  const pages = new Map<string, { id: string; title: string; group?: string; rows: { id: string; title: string }[] }>();
  for (const screen of screens) {
    const id = pageOf(screen);
    const page = pages.get(id) ?? { id, title: screen.page, rows: [] };
    pages.set(id, page);
    if (screen.group) page.group ??= screen.group;
    const row = screen.row?.trim();
    if (row && !page.rows.some((one) => one.id === slug(row))) page.rows.push({ id: slug(row), title: row });
  }
  return [...pages.values()];
}

/** The sheets of all shots with the book's names, and what the same names do to a drawing. */
function sheetsOf(shots: readonly Shot[], { root, scheme }: DropOptions) {
  const all = together(shots.map((shot) => withSources(shot.sheets, root)));
  const names = productNames(all.map((sheet) => sheet.source));
  const classes = moduleNames(all, names);
  let base = "";
  const own: { name: string; source: string; css: string }[] = [];
  for (const { source, css } of all) {
    const name = names.get(source)!;
    const text = forDrawing(scopeKeyframes(withoutTokens(withNames(inScheme(css, scheme), classes)), name));
    const { plain, named } = apart(text);
    base += plain;
    const same = own.find((sheet) => sheet.name === name);
    if (same) same.css += named;
    else if (named) own.push({ name, source, css: named });
  }
  const drawn = (html: string) => withNames(html, classes);
  const asked = new Set(
    askedTokens([base, ...own.map((sheet) => sheet.css), ...shots.map((shot) => drawn(shot.html))].join("\n")),
  );
  const tokens: Record<string, string> = {};
  for (const shot of shots)
    for (const [name, value] of Object.entries(shot.tokens)) if (asked.has(name)) tokens[name] ??= value;
  const faces = [...new Set(shots.flatMap((shot) => blocks(shot.fonts.css)))].join("");
  return {
    drawn,
    sheets: [
      { name: "tokens", css: tokensSheet(tokens) },
      ...(faces ? [{ name: "fonts", css: faces }] : []),
      // Resets come before the classes that change them, whatever file they are from.
      ...(base ? [{ name: "base", css: base }] : []),
      ...own,
    ],
  };
}

const byName = <T extends { name: string }>(all: readonly T[]): T[] =>
  [...new Map(all.map((one) => [one.name, one])).values()].sort((a, b) => (a.name < b.name ? -1 : 1));

function notesOf(taken: readonly Taken[]): string[] {
  const shots = taken.flatMap((one) => one.shots);
  const several = (all: string[]) => [...new Set(all)].sort();
  const sheets = several(shots.flatMap((shot) => shot.unread.sheets));
  const pictures = several(shots.flatMap((shot) => shot.unread.pictures));
  const fonts = several(shots.flatMap((shot) => shot.fonts.missing));
  return [
    ...(sheets.length ? [`Styles from ${sheets.join(", ")} can't be read: the drawings lack them.`] : []),
    ...(pictures.length ? [`Pictures from ${pictures.join(", ")} are left out.`] : []),
    ...(fonts.length ? [`Drawn in another font: ${fonts.join(", ")}.`] : []),
    ...taken.flatMap(({ screen, shots: mine }) =>
      mine.filter((shot) => shot.loading).map((shot) => `${screen.id}, state ${shot.state}: something still loads.`),
    ),
  ];
}

/** `drop.json` and the files it names. */
export function dropOf(unsorted: readonly Taken[], options: DropOptions): DesignRawFile[] {
  const taken = unsorted.filter((one) => one.shots.length).sort((a, b) => inOrder(a.screen, b.screen));
  const shots = taken.flatMap((one) => one.shots);
  const files: DesignRawFile[] = [];
  const text = (name: string, content: string) => {
    files.push({ name, text: content, base64: null });
    return name;
  };
  const bytes = (name: string, { base64 }: RawPicture) => {
    files.push({ name, text: null, base64 });
    return name;
  };

  const { drawn, sheets } = sheetsOf(shots, options);
  const pictures = [
    ...shots.flatMap((shot) => shot.pictures),
    ...shots.flatMap((shot) => shot.sheets).flatMap((sheet) => sheet.pictures),
  ];
  const drop = {
    pages: pagesOf(taken.map((one) => one.screen)),
    frames: taken.map(({ screen, shots: mine }) => {
      const { width, height } = mine[0]!;
      const row = screen.row?.trim();
      return {
        id: screen.id,
        title: screen.title,
        ...(screen.caption && { caption: screen.caption }),
        ...(row && { row: slug(row) }),
        width,
        height,
        states: mine.map((shot) => ({
          id: shot.state,
          title: shot.title,
          file: text(`drawings/${screen.id}.${shot.state}.html`, `${drawn(shot.html)}\n`),
          ...(shot.width !== width && { width: shot.width }),
          ...(shot.height !== height && { height: shot.height }),
        })),
      };
    }),
    sheets: sheets.map((sheet) => ({
      name: sheet.name,
      ...("source" in sheet && { source: sheet.source }),
      file: text(`styles/${sheet.name}.css`, sheet.css),
    })),
    icons: byName(shots.flatMap((shot) => shot.icons)).map(({ name, svg }) => ({
      name,
      file: text(`icons/${name}.svg`, `${svg}\n`),
    })),
    pictures: byName(pictures).map((one) => ({ name: one.name, file: bytes(`pictures/${one.name}`, one) })),
    fonts: byName(shots.flatMap((shot) => shot.fonts.fonts)).map((one) => ({
      name: one.name,
      file: bytes(`fonts/${one.name}`, one),
    })),
    entries: [],
    failed: options.failed,
    notes: notesOf(taken),
    // The host knows whether all were asked for, and says it here.
    full: false,
  };
  text("drop.json", `${JSON.stringify(drop, null, 2)}\n`);
  return files;
}
