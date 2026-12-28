/**
 * What happens to the text of stylesheets before the book gets it. The IDE's own window runs this too, so nothing
 * here comes from Node.
 */
import { splitTop, type RawSheet } from "./inpage.ts";

export interface Sheet {
  name: string;
  source: string;
  css: string;
}

/** The class `local` of a sheet, as the page and the book write it. */
export const scopedName = (sheet: string, local: string) => `${sheet}__${local}`;

/**
 * A name for each of `files`, `/` between folders: the stem, or with as many folders before it as make it the only
 * one. macOS does not tell `Board.css` from `board.css`, so neither may the names.
 */
export function namedApart(
  files: readonly string[],
  stemOf: (file: string) => string,
  isTaken: (name: string, file: string) => boolean,
): Map<string, string> {
  const names = new Map<string, string>();
  const foldersOf = (file: string) => file.split("/").slice(0, -1);
  const called = (file: string, folders: number) =>
    [...(folders ? foldersOf(file).slice(-folders) : []), stemOf(file)].join("-");
  for (const file of files) {
    const deepest = foldersOf(file).length;
    for (let folders = 0; folders <= deepest; folders++) {
      const name = called(file, folders);
      const isDouble = files.some(
        (other) => other !== file && called(other, folders).toLowerCase() === name.toLowerCase(),
      );
      if ((isDouble || isTaken(name, file)) && folders < deepest) continue;
      names.set(file, name.replaceAll("__", "_"));
      break;
    }
  }
  return names;
}

/** Two lists of rules as one. A new rule stands behind the one it follows, since the later of two wins. */
function joined(known: Set<string> | undefined, more: readonly string[]): Set<string> {
  if (!known) return new Set(more);
  if (more.every((rule) => known.has(rule))) return known;
  const places = new Map([...known].map((rule, i) => [rule, i]));
  const behind = new Map<number, string[]>();
  let at = -1;
  for (const rule of new Set(more)) {
    const place = places.get(rule);
    if (place !== undefined) at = Math.max(at, place);
    else behind.set(at, [...(behind.get(at) ?? []), rule]);
  }
  return new Set([...(behind.get(-1) ?? []), ...[...known].flatMap((rule, i) => [rule, ...(behind.get(i) ?? [])])]);
}

/**
 * The sheets of all screens as one list. A sheet a later screen brings stands behind the one it follows there, so
 * the order does not depend on which screen loads what.
 */
export function together(screens: readonly (readonly RawSheet[])[]): RawSheet[] {
  const order: string[] = [];
  const rules = new Map<string, Set<string>>();
  const pictures = new Map<string, RawSheet["pictures"]>();
  for (const sheets of screens) {
    let at = 0;
    for (const { source, css, pictures: mine } of sheets) {
      const known = order.indexOf(source);
      if (known < 0) order.splice(at, 0, source);
      at = Math.max(at, (known < 0 ? at : known) + 1);
      rules.set(source, joined(rules.get(source), blocks(css)));
      pictures.set(source, [...(pictures.get(source) ?? []), ...mine]);
    }
  }
  return order.map((source) => ({
    source,
    css: [...rules.get(source)!].join(""),
    pictures: [...new Map(pictures.get(source)!.map((one) => [one.name, one])).values()],
  }));
}

/**
 * `now` in the order of `before`, the book's: which part of the app loads first is chance, and must not move the
 * lines of a sheet. What is new stands behind the one it follows.
 */
export function asBefore(now: readonly string[], before: readonly string[], keyOf = (one: string) => one): string[] {
  const mine = new Map(now.map((one) => [keyOf(one), one]));
  const order = joined(new Set(before.map(keyOf)), [...mine.keys()]);
  return [...order].flatMap((key) => mine.get(key) ?? []);
}

/** The rules of a sheet in the book's form: each ends with a `}` at the start of a line. */
export const blocks = (css: string) => css.match(/[^]*?^\}\n/gm) ?? [];

const isRoot = (selector: string) => /^(?::root|html)(?:[.:[][^\s>+~]*)?$/.test(selector);

/**
 * Leaves out what the book has in files of its own: the custom properties of the page's outer element
 * (`tokens.css`) and the fonts (`fonts.css`).
 */
export function withoutTokens(css: string): string {
  return blocks(css)
    .filter((rule) => !rule.startsWith("@font-face"))
    .map((rule) => {
      const open = rule.indexOf("{");
      if (!splitTop(rule.slice(0, open), ",").every(isRoot)) return rule;
      const kept = splitTop(rule.slice(open + 1, rule.lastIndexOf("}")), ";").filter((one) => !one.startsWith("--"));
      return kept.length ? `${rule.slice(0, open)}{\n${kept.map((one) => `  ${one};\n`).join("")}}\n` : "";
    })
    .join("");
}

/** `@keyframes spin` of the sheet `base` becomes `base__spin`, with the animations of that sheet that use it. */
export function scopeKeyframes(css: string, sheet: string): string {
  const own = [...css.matchAll(/@keyframes\s+("?)([\w-]+)\1/g)].map((found) => found[2]!);
  const names = new Set(own.filter((name) => !name.startsWith(`${sheet}__`)));
  if (!names.size) return css;
  const swap = (text: string) => text.replace(/[\w-]+/g, (word) => (names.has(word) ? scopedName(sheet, word) : word));
  return css
    .replace(/(@keyframes\s+)"?([\w-]+)"?/g, (_, head: string, name: string) => head + swap(name))
    .replace(/(\banimation(?:-name)?:)([^;]*)/g, (_, head: string, value: string) => head + swap(value));
}

/** The custom properties a text asks for. */
export function askedTokens(text: string): string[] {
  return [...new Set([...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((found) => found[1]!))].sort();
}

export function tokensSheet(values: Readonly<Record<string, string>>): string {
  const lines = Object.keys(values)
    .sort()
    .map((name) => `  ${name}: ${values[name]!.replace(/\s+/g, " ")};\n`);
  return `:root {\n${lines.join("")}}\n`;
}

// ---------------------------------------------------------------------------------------------
// Products whose build the capture does not know

/** Names a sheet of the product can't have: the book writes these itself. */
const BOOKS = new Set(["tokens", "base", "fonts", "editor", "earlier", "page", "order"]);
const ENDING = /\.(?:css|scss|sass|less|styl|stylus|pcss|postcss|vue|svelte|astro|html?|[cm]?[jt]sx?)$/i;

/** What a build puts behind a file's name: `3f2a91bc`, `DiwrgTda`. A word is none. */
const isHash = (text: string) =>
  /^(?=.*\d)[0-9a-f]{8,}$/.test(text) || (text.length === 8 && /[A-Z]/.test(text.slice(1)));

/** `index` of `assets/index-DiwrgTda.css`: another build of the same file gives it another ending. */
function stemOfProduct(file: string): string {
  const stem = file.slice(file.lastIndexOf("/") + 1).replace(ENDING, "");
  // Vite's eight characters may have a dash among them.
  const [, before, hash] = /^(.+)[.-]([\w-]{8})$/.exec(stem) ?? /^(.+)[.-](\w{9,})$/.exec(stem) ?? [];
  const kept = before && hash && isHash(hash) ? before : isHash(stem) ? "" : stem;
  return (
    kept
      .replace(/\.module$/, "")
      .replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sheet"
  );
}

/**
 * The file a page names on a sheet: its path from the checkout, or its address's path. Never says where on this
 * computer the checkout is.
 */
export function productSource(id: string, root: string): string {
  let file = id.split(/[?#]/)[0]!.replaceAll("\\", "/");
  try {
    file = decodeURI(file);
  } catch {
    // A percent sign that stands for itself.
  }
  file = file.replace(/^[a-z][\w+.-]*:\/\/[^/]*\//i, "/").replace(/^\/@fs\//, "/");
  const base = `${root.replaceAll("\\", "/").replace(/\/$/, "")}/`;
  const isInside = file.startsWith(base);
  if (isInside) file = file.slice(base.length);
  const library = file.lastIndexOf("node_modules/");
  if (library >= 0) return file.slice(library);
  const isAddress = /^[a-z][\w+.-]*:\/\//i.test(id) && !id.includes("/@fs/");
  if (isInside || isAddress || !file.startsWith("/")) return file.replace(/^\//, "");
  return file.split("/").slice(-2).join("/");
}

/** Sheets written in the page itself are `page`; those behind a sheet with a file are `page-2`. */
export function withSources(sheets: readonly RawSheet[], root: string): RawSheet[] {
  let pages = 0;
  let isPage = false;
  return sheets.map((sheet) => {
    if (!sheet.source && !isPage) pages++;
    isPage = !sheet.source;
    if (isPage) return { ...sheet, source: pages === 1 ? "page" : `page-${pages}` };
    return sheet.source === "editor" ? sheet : { ...sheet, source: productSource(sheet.source, root) };
  });
}

/** The name in the book of each source `withSources` gave. Sheets of one package share theirs. */
export function productNames(sources: readonly string[]): Map<string, string> {
  const names = new Map<string, string>();
  const files: string[] = [];
  for (const source of sources) {
    if (/^(?:page(?:-\d+)?|editor)$/.test(source)) names.set(source, source);
    else if (source.startsWith("node_modules/")) {
      const parts = source.split("/").slice(1);
      const name = parts[0]!.startsWith("@") ? parts.slice(0, 2).join("-") : parts[0]!;
      names.set(source, `lib-${name.replace(/[^\w-]/g, "")}`);
    } else files.push(source);
  }
  const isTaken = (name: string) => BOOKS.has(name.toLowerCase());
  const used = new Set([...names.values()].map((name) => name.toLowerCase()));
  for (const [file, name] of namedApart(files, stemOfProduct, isTaken)) {
    const plain = name.replace(/[^\w-]+/g, "-").replace(/^-+/, "") || "sheet";
    const first = isTaken(plain) ? `${plain}-css` : plain;
    let free = first;
    for (let more = 2; used.has(free.toLowerCase()); more++) free = `${first}-${more}`;
    used.add(free.toLowerCase());
    names.set(file, free);
  }
  return names;
}

/** `_bar_1x2y3_5`: Vite's name for the class `bar`, with a digest of its file and the line. */
const BY_VITE = /^_(.+)_([a-z0-9]{5,})_\d+$/i;
/** `board_bar__a1B2c`: that of webpack and Next.js, with its file and a digest of its place. */
const BY_WEBPACK = /^([a-z][\w-]*?)_([a-z][\w-]*)__([\w-]{5})$/i;
const isShortHash = (text: string) => /\d/.test(text) || (/[a-z]/.test(text) && /[A-Z]/.test(text.slice(1)));

/**
 * What the book calls the classes a tool named from CSS modules: `<sheet>__bar`, which stays when a line above it
 * changes. All sheets of a run are looked at together, because two of them may have the same name for two things.
 * Webpack's own name says the file and stays while the file does, so one that is not the only one is left as it is.
 */
export function moduleNames(
  sheets: readonly Pick<RawSheet, "source" | "css">[],
  names: ReadonlyMap<string, string>,
): Map<string, string> {
  const wanted = new Map<string, string[]>();
  for (const { source, css } of sheets) {
    const files: string[] = [];
    const said = css.matchAll(/(?:\.|@keyframes\s+)(-?[A-Za-z_][\w-]*)/g);
    for (const name of new Set([...said].map((found) => found[1]!))) {
      const vite = BY_VITE.exec(name);
      const webpack = vite ? null : BY_WEBPACK.exec(name);
      let called: string;
      if (vite) {
        const [, local, hash] = vite;
        if (!files.includes(hash!)) files.push(hash!);
        // One file of a build may hold several modules.
        const at = files.indexOf(hash!);
        called = scopedName(`${names.get(source) ?? "page"}${at ? `-${at + 1}` : ""}`, local!);
      } else if (webpack && isShortHash(webpack[3]!)) called = scopedName(webpack[1]!, webpack[2]!);
      else continue;
      const others = wanted.get(called) ?? [];
      if (!others.includes(name)) wanted.set(called, [...others, name]);
    }
  }
  return new Map([...wanted].filter(([, from]) => from.length === 1).map(([called, [name]]) => [name!, called]));
}

/** Puts the new names in a sheet or a drawing alike. */
export const withNames = (text: string, names: ReadonlyMap<string, string>) =>
  names.size ? text.replace(/[\w-]+/g, (word) => names.get(word) ?? word) : text;

const HOLDS_RULES = /^@(?:media|supports|layer|container|scope|starting-style)\b/;

/** Every rule of a sheet in the book's form through `change`, also those inside `@media` and the like. */
function eachRule(css: string, change: (head: string, body: string) => string): string {
  return blocks(css)
    .map((whole) => {
      // `@layer a, b;` before a rule. A drawing has the layers in the order they come.
      const rule = whole.replace(/^(?:@[^{;]*;\n)+/, "");
      const open = rule.indexOf("{");
      const head = rule.slice(0, open).trim();
      if (!HOLDS_RULES.test(head)) return change(head, rule.slice(open));
      const inner = rule.slice(open + 2, rule.lastIndexOf("}")).replace(/^ {2}/gm, "");
      const kept = eachRule(inner, change).replace(/^(?=.)/gm, "  ");
      return kept && `${head} {\n${kept}}\n`;
    })
    .join("");
}

/** Whether a selector names a class outside brackets, as the book counts when it cuts a sheet to what is used. */
function namesClass(selector: string): boolean {
  let plain = selector.replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
  for (let before = ""; before !== plain;) {
    before = plain;
    plain = plain.replace(/\([^()]*\)/g, "");
  }
  return plain.includes(".");
}

/**
 * Rules for plain elements (`table`, `body > main`) apart from those with a class. The book keeps the first kind only
 * in `base`, so they go there.
 */
export function apart(css: string): { plain: string; named: string } {
  const only = (isPlain: boolean) =>
    eachRule(css, (head, body) => {
      if (head.startsWith("@")) return isPlain === head.startsWith("@property") ? `${head} ${body}` : "";
      const kept = splitTop(head, ",").filter((selector) => namesClass(selector) !== isPlain);
      return kept.length ? `${kept.join(",\n")} ${body}` : "";
    });
  return { plain: only(true), named: only(false) };
}

const drawnAs = (name: string) => `div:where([data-page="${name}"])`;

/**
 * In a drawing the page's `<body>` is a `<div data-page="body">`, and so is an `<html>` that has a class. Their rules
 * name those instead, with the same weight. A plain `html` stays: sizes in `rem` come from it.
 */
export function forDrawing(css: string): string {
  const swap = (selector: string) =>
    selector
      .replace(/(^|[\s>+~(,])body(?![\w-])/g, (_, before: string) => before + drawnAs("body"))
      .replace(/(^|[\s>+~(,])(?:html|:root)(?=[.#[:]|\s*>)/g, (_, before: string) => before + drawnAs("html"));
  return eachRule(css, (head, body) =>
    head.startsWith("@") ? `${head} ${body}` : `${splitTop(head, ",").map(swap).join(",\n")} ${body}`,
  );
}

/**
 * Answers what a sheet asks about light and dark. A drawing would otherwise follow whoever looks at it. The two widths
 * are always and never true.
 */
export const inScheme = (css: string, scheme: "light" | "dark") =>
  css.replace(/\(\s*prefers-color-scheme\s*:\s*(\w+)\s*\)/g, (_, asked: string) =>
    asked === scheme ? "(min-width: 0px)" : "(max-width: 0px)",
  );
