/** Writes what a run saw as the folder `openidea-design take` reads. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { splitTop, type RawIcon, type RawPicture, type RawSheet } from "./inpage.ts";
import { GROUPS, type Screen } from "./screens/screen.ts";
import {
  asBefore,
  askedTokens,
  blocks,
  nameOf,
  scopeKeyframes,
  sourceOf,
  together,
  tokensSheet,
  withoutTokens,
  type Sheet,
} from "./sheets.ts";

/** One state of a screen, cut out. */
export interface Shot {
  state: string;
  title: string;
  html: string;
  width: number;
  height: number;
  pictures: RawPicture[];
  icons: RawIcon[];
  sheets: RawSheet[];
  tokens: Record<string, string>;
}

/** A screen with all of its states. One that failed is not among them. */
export interface Taken {
  screen: Screen;
  shots: Shot[];
}

export interface DropState {
  id: string;
  title: string;
  file: string;
  width?: number;
  height?: number;
}

export interface DropFrame {
  id: string;
  title: string;
  caption?: string;
  row?: string;
  width: number;
  height: number;
  entry?: string;
  states: DropState[];
}

export interface DropEntry {
  id: string;
  kind: "component";
  name: string;
  state: "inUse";
  frame: string;
  path: string;
}

export interface Drop {
  pages: { id: string; title: string; group: { id: string; title: string }; rows: { id: string; title: string }[] }[];
  frames: DropFrame[];
  sheets: { name: string; source: string; file: string }[];
  icons: { name: string; file: string }[];
  pictures: { name: string; file: string }[];
  fonts: { name: string; file: string }[];
  entries: DropEntry[];
  /** Every screen of the list is in it, so what is not has left the product. */
  full: boolean;
  /** What a person runs to draw a page of the shelf again. */
  capture: string;
}

const pageOf = (id: string) => id.slice(0, id.indexOf("/"));
const rowId = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "row";

/** Pages, frames and entries, in list order. */
export function outline(taken: readonly Taken[], full: boolean): Pick<Drop, "pages" | "frames" | "entries" | "full"> {
  const pages = new Map<string, Drop["pages"][number]>();
  const frames: DropFrame[] = [];
  const entries: DropEntry[] = [];
  for (const { screen, shots } of taken) {
    const [first] = shots;
    if (!first) continue;
    const id = pageOf(screen.id);
    const page = pages.get(id) ?? {
      id,
      title: screen.page,
      group: { id: screen.group, title: GROUPS[screen.group] },
      rows: [],
    };
    pages.set(id, page);
    const row = screen.row === undefined ? undefined : rowId(screen.row);
    if (row && !page.rows.some((one) => one.id === row)) page.rows.push({ id: row, title: screen.row! });
    const entry = screen.component ? screen.id.replace("/", "-") : undefined;
    frames.push({
      id: screen.id,
      title: screen.title,
      ...(screen.caption && { caption: screen.caption }),
      ...(row && { row }),
      width: first.width,
      height: first.height,
      ...(entry && { entry }),
      states: shots.map((shot) => ({
        id: shot.state,
        title: shot.title,
        file: `drawings/${screen.id}.${shot.state}.html`,
        ...(shot.width !== first.width && { width: shot.width }),
        ...(shot.height !== first.height && { height: shot.height }),
      })),
    });
    if (entry)
      entries.push({
        id: entry,
        kind: "component",
        name: screen.title,
        state: "inUse",
        frame: screen.id,
        path: screen.component!,
      });
  }
  return { pages: [...pages.values()], frames, entries, full };
}

const FONTS = [
  "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
];

/** The Latin faces of `src/styles/fonts.css`, with the book's own files. */
export function fontsSheet(source: string): string {
  const faces = source.match(/@font-face \{[^}]*\}/g) ?? [];
  return FONTS.map((font) => {
    const face = faces.find((one) => one.includes(font));
    if (!face) throw new Error(`src/styles/fonts.css has no face with ${path.posix.basename(font)}`);
    const lines = face
      .slice(face.indexOf("{") + 1, -1)
      .split(";")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .map((line) => `  ${line.replace(font, `book:fonts/${path.posix.basename(font)}`)};\n`);
    return `@font-face {\n${lines.join("")}}\n`;
  }).join("");
}

/**
 * The sheets of the book, in the order the product loads them. `tokens` and `fonts` stand first, because
 * `global.css` brings them before its own rules.
 */
export function bookSheets(
  screens: readonly (readonly RawSheet[])[],
  drawings: readonly string[],
  tokens: Readonly<Record<string, string>>,
  names: ReadonlyMap<string, string>,
  fonts: string,
): Sheet[] {
  const sheets: Sheet[] = [];
  for (const { source, css } of together(screens)) {
    const name = nameOf(source, names);
    // Sheets of the capture's own page and those a feature writes for one element are not the product's.
    // Tokens and fonts are written below.
    if (!name || name === "tokens" || name === "fonts") continue;
    const text = scopeKeyframes(withoutTokens(css), name);
    const same = sheets.find((sheet) => sheet.name === name);
    if (same) same.css += text;
    else if (text) sheets.push({ name, source, css: text });
  }
  const asked = new Set(askedTokens([...sheets.map((sheet) => sheet.css), ...drawings].join("\n")));
  const used = Object.fromEntries(Object.entries(tokens).filter(([name]) => asked.has(name)));
  return [
    { name: "tokens", source: "src/styles/tokens.css", css: tokensSheet(used) },
    { name: "fonts", source: "src/styles/fonts.css", css: fonts },
    ...sheets,
  ];
}

const BOOK_STYLES = ".openidea/design/styles";
/**
 * A rule without what the book writes its own way: the names of pictures, blanks, the line that names the source, and
 * the second selector for a hover, focus or press that a still picture shows.
 */
const ruleKey = (rule: string) =>
  rule
    .replace(/\/\*[^]*?\*\//g, "")
    .replace(/url\([^)]*\)/g, "url()")
    .replace(/[^{}]+(?=\{)/g, (head) =>
      splitTop(head, ",")
        .filter((selector) => !selector.includes("[data-shown"))
        .join(","),
    )
    .replace(/\s+/g, "");

/** The sheets in the order the book has them, and so the rules of the editor's, which its parts write as they load. */
export function inBookOrder(sheets: readonly Sheet[], styles: string): Sheet[] {
  const read = (file: string) => {
    const at = path.join(styles, file);
    return existsSync(at) ? readFileSync(at, "utf8") : "";
  };
  const byName = new Map(sheets.map((sheet) => [sheet.name, sheet]));
  const order = asBefore([...byName.keys()], read("order.txt").split("\n").filter(Boolean));
  return order.map((name) => {
    const sheet = byName.get(name)!;
    if (name !== "editor") return sheet;
    return { ...sheet, css: asBefore(blocks(sheet.css), blocks(read("editor.css")), ruleKey).join("") };
  });
}

export interface DropOptions {
  root: string;
  folder: string;
  names: ReadonlyMap<string, string>;
  full: boolean;
}

export function writeDrop(taken: readonly Taken[], { root, folder, names, full }: DropOptions): Drop {
  const shots = taken.flatMap((one) => one.shots);
  // What an earlier run left would be taken for this one's.
  for (const old of ["drawings", "styles", "icons", "pictures", "fonts", "drop.json"])
    rmSync(path.join(folder, old), { recursive: true, force: true });
  const put = (file: string, content: string | Buffer) => {
    const at = path.join(folder, file);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, content);
    return file;
  };

  const tokens: Record<string, string> = {};
  for (const shot of shots) for (const [name, value] of Object.entries(shot.tokens)) tokens[name] ??= value;
  const drawings = shots.map((shot) => shot.html);
  const fonts = fontsSheet(readFileSync(path.join(root, "src/styles/fonts.css"), "utf8"));
  // Vite names a sheet by its path on this computer, a page a sheet of its own by its address.
  const seen = shots.map((shot) => shot.sheets.map((sheet) => ({ ...sheet, source: sourceOf(sheet.source, root) })));
  const icons = new Map(shots.flatMap((shot) => shot.icons).map((icon) => [icon.name, icon]));
  const pictures = new Map(
    [...shots.flatMap((shot) => shot.pictures), ...seen.flat().flatMap((sheet) => sheet.pictures)].map((one) => [
      one.name,
      one,
    ]),
  );

  const drop: Drop = {
    ...outline(taken, full),
    capture: "pnpm design:capture --only {frames}",
    sheets: inBookOrder(bookSheets(seen, drawings, tokens, names, fonts), path.join(root, BOOK_STYLES)).map(
      ({ name, source, css }) => ({
        name,
        source,
        file: put(`styles/${name}.css`, css),
      }),
    ),
    icons: [...icons.values()]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, svg }) => ({ name, file: put(`icons/${name}.svg`, `${svg}\n`) })),
    pictures: [...pictures.values()]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, base64 }) => ({ name, file: put(`pictures/${name}`, Buffer.from(base64, "base64")) })),
    fonts: FONTS.map((font) => {
      const name = path.posix.basename(font);
      mkdirSync(path.join(folder, "fonts"), { recursive: true });
      copyFileSync(path.join(root, "node_modules", font), path.join(folder, "fonts", name));
      return { name, file: `fonts/${name}` };
    }),
  };
  for (const { screen, shots: mine } of taken)
    for (const shot of mine) put(`drawings/${screen.id}.${shot.state}.html`, `${shot.html}\n`);
  put("drop.json", `${JSON.stringify(drop, null, 2)}\n`);
  return drop;
}
