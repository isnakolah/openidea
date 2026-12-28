import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";

/** A file of this folder that imports nothing, as a script. */
export const plainScript = (file: string) =>
  stripTypeScriptTypes(readFileSync(path.join(import.meta.dirname, file), "utf8")).replace(/^export /gm, "");

/** `inpage.ts` as a script that any page can run: it puts its functions on `window.inpage`. */
export function inpageScript(): string {
  const source = readFileSync(path.join(import.meta.dirname, "inpage.ts"), "utf8");
  const names = [...source.matchAll(/^export (?:async )?function (\w+)/gm)].map((found) => found[1]!);
  return `(() => {\n${plainScript("inpage.ts")}\nwindow.inpage = { ${names.join(", ")} };\n})();`;
}
