/** Names of the product's sheets, and what the capture does with their text before the book gets it. */
import { readdirSync } from "node:fs";
import path from "node:path";
import { namedApart } from "./rules.ts";

export {
  asBefore,
  askedTokens,
  blocks,
  scopedName,
  scopeKeyframes,
  together,
  tokensSheet,
  withoutTokens,
  type Sheet,
} from "./rules.ts";

/** Every stylesheet under `src/`, from the checkout. */
export function sheetFiles(root: string): string[] {
  return readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => `src/${file.split(path.sep).join("/")}`)
    .sort();
}

const stemOf = (file: string) => path.posix.basename(file).replace(/(?:\.module)?\.css$/, "");
/** Files whose name in the book is not their stem. */
const NAMED: Record<string, string> = { "src/styles/global.css": "base" };

const OWN = new Set(["tokens", "base", "fonts", "editor", "earlier"]);

/** The name in the book of each of `files`, from the checkout: the stem, or with folders before it (`namedApart`). */
export function sheetNames(files: readonly string[]): Map<string, string> {
  const names = new Map<string, string>();
  const open = files.filter((file) => {
    if (NAMED[file]) names.set(file, NAMED[file]);
    return !NAMED[file];
  });
  // `tokens.css` is written from the page itself, so its own file may have the name.
  const isTaken = (name: string, file: string) => OWN.has(name.toLowerCase()) && file !== `src/styles/${name}.css`;
  return new Map([...names, ...namedApart(open, stemOf, isTaken)]);
}

/** The file a page names on a sheet, without where the checkout is. */
export function sourceOf(id: string, root: string): string {
  const file = decodeURI(id.split("?")[0]!).replaceAll("\\", "/");
  const base = root.replaceAll("\\", "/").replace(/\/$/, "");
  const inside = file.startsWith(`${base}/`) ? file.slice(base.length + 1) : file.replace(/^https?:\/\/[^/]+\//, "");
  const library = inside.lastIndexOf("node_modules/");
  return library < 0 ? inside : inside.slice(library + "node_modules/".length);
}

/** `lib-katex` for a sheet of a package, `lib-xterm-xterm` for one of `@xterm/xterm`. */
function libraryName(source: string): string {
  const parts = source.split("/");
  const name = source.startsWith("@") ? parts.slice(0, 2).join("-") : parts[0]!;
  return `lib-${name.replace(/\.css$/, "").replace(/[^\w-]/g, "")}`;
}

export function nameOf(source: string, names: ReadonlyMap<string, string>): string | null {
  if (source === "editor") return "editor";
  if (names.has(source)) return names.get(source)!;
  return source.endsWith(".css") && !source.startsWith("src/") && !source.startsWith("capture/")
    ? libraryName(source)
    : null;
}
