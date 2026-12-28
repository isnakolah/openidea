/**
 * `pnpm gen:capture`: writes what the IDE's built-in browser runs in a page to capture it. Rust takes it from these
 * files, so an IDE without this folder has it too.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inpageScript, plainScript } from "./inpage-script.ts";

const HEAD = "// Written by `pnpm gen:capture` from capture/. Change it there.\n";
const FOLDER = "crates/ide-browser/src/js";

/** Each file from the checkout, with what belongs in it. */
export const scripts = (): Record<string, string> => ({
  [`${FOLDER}/capture.js`]: `${HEAD}${inpageScript()}\n`,
  // Before the page's own scripts. The numbers are put in by `crates/ide-browser/src/capture.rs`.
  [`${FOLDER}/capture-start.js`]: `${HEAD}${plainScript("seed.ts")}`,
});

const root = path.join(import.meta.dirname, "..");

/** The files that no longer say what their source says. */
export const stale = (read = (file: string) => readFileSync(path.join(root, file), "utf8")) =>
  Object.entries(scripts())
    .filter(([file, text]) => {
      try {
        return read(file) !== text;
      } catch {
        return true;
      }
    })
    .map(([file]) => file);

if (process.argv[1] === import.meta.filename) {
  for (const [file, text] of Object.entries(scripts())) {
    writeFileSync(path.join(root, file), text);
    console.log(file);
  }
}
