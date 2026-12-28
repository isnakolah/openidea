/**
 * Writes the Built shelf of the design book from the product itself.
 *
 *   pnpm design:capture                          every screen
 *   pnpm design:capture --only work-board/bar,settings
 *   pnpm design:capture --check [--only …]       writes nothing in the book; says what differs, and exits 1
 *   pnpm design:capture --list                   the screens, and what is not covered
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Page } from "@playwright/test";
import { differing, draw, freshPage, isAlike, pictureOf, proofPage, startServer } from "./browser.ts";
import { changes, isSameDrawing, isSamePage, movedRule } from "./compare.ts";
import { completeness, everything, floatingFiles, readRegistry, type Completeness, type LeftOut } from "./complete.ts";
import { writeDrop, type Shot, type Taken } from "./drop.ts";
import type { RawSheet } from "./inpage.ts";
import { privateIn, privateWords, thisComputer } from "./private.ts";
import { allScreens, chosen, mistakes } from "./screens/index.ts";
import { WINDOW, type Screen } from "./screens/screen.ts";
import { sheetFiles, sheetNames } from "./sheets.ts";
import { takeIn, type Told } from "./taken.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const DROP = path.join(ROOT, "target/design-capture");
const BOOK = ".openidea/design";
const FOUNDATIONS = ["entries/colours.json", "entries/type.json", "entries/spacing.json"];
const BUILT = ["built", "styles", "fonts", "pictures", "icons.html", ...FOUNDATIONS];
const PAGES = 4;

const { values: asked } = parseArgs({
  options: { only: { type: "string" }, check: { type: "boolean" }, list: { type: "boolean" } },
});
const only =
  asked.only
    ?.split(",")
    .map((id) => id.trim())
    .filter(Boolean) ?? null;

interface Failure {
  screen: string;
  why: string;
}

/** What went wrong in a line. An `expect` names what it looked for further down. */
const firstLine = (error: unknown) => {
  const lines = (error instanceof Error ? error.message : String(error)).split("\n");
  const what = lines.find((line) => /^\s*Locator:/.test(line))?.trim();
  return what ? `${lines[0]} ${what}` : lines[0]!;
};

/** Runs `work` for each of `all`, at most `most` at a time; the answers are in the order of `all`. */
async function each<T, R>(all: readonly T[], most: number, work: (one: T) => Promise<R>): Promise<R[]> {
  const answers: R[] = [];
  let next = 0;
  const worker = async () => {
    // oxlint-disable-next-line no-await-in-loop -- each worker does one at a time
    for (let i = next++; i < all.length; i = next++) answers[i] = await work(all[i]!);
  };
  await Promise.all(Array.from({ length: most }, worker));
  return answers;
}

/** The book's command line, built once: starting cargo for every drawing would take longer than the capture. */
function bookTool(): (root: string, ...args: string[]) => Told {
  const out = execFileSync(
    "cargo",
    ["build", "-q", "-p", "ide-design", "--bin", "openidea-design", "--message-format=json"],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const made = out
    .split("\n")
    .filter((line) => line.includes('"executable":"'))
    .map((line) => (JSON.parse(line) as { executable: string }).executable)
    .at(-1);
  if (!made) throw new Error("cargo did not say where openidea-design is");
  return (root, ...args) => {
    const done = spawnSync(made, [...args, "--root", root], { encoding: "utf8", maxBuffer: 1 << 26 });
    if (done.error) throw done.error;
    return { good: done.status === 0, said: `${done.stdout}${done.stderr}`.trim() };
  };
}

/** The capture's own side of a book, by path. Pictures and fonts by their bytes. */
function builtFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  const book = path.join(root, BOOK);
  for (const part of BUILT) {
    const at = path.join(book, part);
    if (!existsSync(at)) continue;
    const names = part.includes(".")
      ? [part]
      : readdirSync(at, { recursive: true, withFileTypes: true })
          .filter((file) => file.isFile())
          .map((file) => path.relative(book, path.join(file.parentPath, file.name)));
    for (const name of names) files.set(name.split(path.sep).join("/"), readFileSync(path.join(book, name), "latin1"));
  }
  return files;
}

/** Drawings by `page/frame/state`, the way the book names them. */
const spots = (files: readonly string[]) =>
  files.flatMap((file) => /^built\/([^/]+)\/([^/.]+)\.([^/.]+)\.html$/.exec(file)?.slice(1).join("/") ?? []);

const secrets = privateWords(thisComputer(ROOT));

/** The same picture comes out a little different each time. One that looks like the book's is the book's. */
async function withKnownPictures(page: Page, spot: string, shot: Shot): Promise<Shot> {
  const [group, frame, state] = spot.split("/");
  const file = path.join(ROOT, BOOK, "built", group!, `${frame}.${state}.html`);
  if (!existsSync(file) || !shot.pictures.length) return shot;
  const named = (html: string) => [
    ...new Set([...html.matchAll(/book:pictures\/([\w-]+\.png)/g)].map(([, name]) => name!)),
  ];
  const [now, before] = [named(shot.html), named(readFileSync(file, "utf8"))];
  if (now.length !== before.length) return shot;
  let { html, pictures } = shot;
  for (const [i, name] of now.entries()) {
    const picture = pictures.find((one) => one.name === name);
    const old = path.join(ROOT, BOOK, "pictures", before[i]!);
    if (!picture || !existsSync(old)) continue;
    const bytes = readFileSync(old);
    // oxlint-disable-next-line no-await-in-loop -- one page, one picture at a time
    if ((await differing(page, Buffer.from(picture.base64, "base64"), bytes)) > 0) continue;
    html = html.replaceAll(`book:pictures/${name}`, `book:pictures/${before[i]}`);
    pictures = pictures.map((one) => (one === picture ? { name: before[i]!, base64: bytes.toString("base64") } : one));
  }
  return { ...shot, html, pictures };
}

async function capture(browser: Browser, address: string, screens: readonly Screen[]) {
  const beside = await proofPage(browser);
  const failures: Failure[] = [];
  const loading: string[] = [];
  const pictures = new Map<string, Buffer>();
  // The same sheet comes with every screen; it is kept once.
  const kept = new Map<string, RawSheet>();
  const once = (sheet: RawSheet) => {
    const key = `${sheet.source}\n${sheet.css}`;
    if (!kept.has(key)) kept.set(key, sheet);
    return kept.get(key)!;
  };
  let done = 0;
  const all = await each(screens, PAGES, async (screen): Promise<Taken | null> => {
    const shots: Shot[] = [];
    try {
      for (const state of screen.states) {
        // oxlint-disable-next-line no-await-in-loop -- the states of a screen in turn; screens run side by side
        const seen = await draw(browser, address, screen, state);
        const { picture, spinner } = seen;
        // oxlint-disable-next-line no-await-in-loop -- as above
        const shot = await withKnownPictures(beside, `${screen.id}/${state.id}`, seen.shot);
        const found = privateIn(shot.html, secrets);
        if (found.length) throw new Error(`${state.id} shows ${found.join(" and ")}`);
        shots.push({ ...shot, sheets: shot.sheets.map(once) });
        pictures.set(`${screen.id}/${state.id}`, picture);
        if (spinner) loading.push(`${screen.id}/${state.id}  ${spinner}`);
      }
      return { screen, shots };
    } catch (error) {
      failures.push({ screen: screen.id, why: firstLine(error) });
      return null;
    } finally {
      done++;
      if (done % 25 === 0) console.log(`${done} of ${screens.length}`);
    }
  });
  await beside.context().close();
  return { taken: all.filter((one) => one !== null), failures, loading, pictures };
}

/** Compares each drawing, put together by the book, with the picture of the screen it was cut from. */
async function prove(
  browser: Browser,
  taken: readonly Taken[],
  pictures: ReadonlyMap<string, Buffer>,
  show: (spot: string, out: string) => Told,
) {
  const unlike: string[] = [];
  const documents = path.join(DROP, "documents");
  const bad = path.join(DROP, "unlike");
  for (const folder of [documents, bad]) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
  }
  const page = await proofPage(browser);
  for (const { screen, shots } of taken)
    for (const shot of shots) {
      const spot = `${screen.id}/${shot.state}`;
      const name = spot.replaceAll("/", ".");
      const file = path.join(documents, `${name}.html`);
      const shown = show(spot, file);
      if (!shown.good) {
        unlike.push(`${spot}  ${firstLine(shown.said)}`);
        continue;
      }
      const before = pictures.get(spot)!;
      // oxlint-disable-next-line no-await-in-loop -- one page shows them in turn
      const after = await pictureOf(page, file, shot);
      // oxlint-disable-next-line no-await-in-loop -- one page shows them in turn
      const part = await differing(page, before, after);
      if (isAlike(part)) continue;
      unlike.push(`${spot}  ${(part * 100).toFixed(1)}%`);
      writeFileSync(path.join(bad, `${name}.screen.png`), before);
      writeFileSync(path.join(bad, `${name}.drawing.png`), after);
    }
  await page.context().close();
  return unlike;
}

function sayCoverage({ missing, stale, later, leftOut }: Completeness) {
  const counts = Object.entries(later).map(([kind, count]) => `${count} ${kind}`);
  console.log(`Left out: ${leftOut}${counts.length ? `, of which later: ${counts.join(", ")}` : ""}`);
  if (stale.length) console.log(`In left-out.json for nothing:\n${stale.map((name) => `  ${name}`).join("\n")}`);
  if (missing.length)
    console.log(`Not covered, and not in capture/left-out.json:\n${missing.map((name) => `  ${name}`).join("\n")}`);
}

/** Whether a file of the book says the same as one that was captured on another computer. */
function isSameFile(a: string, b: string, file: string): boolean {
  if (file.startsWith("built/") && file.endsWith(".html")) return isSameDrawing(a, b);
  return file.endsWith("/page.json") ? isSamePage(a, b) : a === b;
}

const list = (title: string, lines: readonly string[]) => {
  if (lines.length) console.log(`${title}: ${lines.length}\n${lines.map((line) => `  ${line}`).join("\n")}`);
};

async function main(): Promise<number> {
  const started = Date.now();
  if (!asked.list && !existsSync(path.join(ROOT, BOOK, "book.json"))) {
    throw new Error(
      `${BOOK}/book.json is not there. Without its "samples" the book takes no drawing with a ticket such as ORD-123. ` +
        "design/book/SPEC.md, section 3, has one to start from.",
    );
  }
  const leftOut = JSON.parse(readFileSync(path.join(ROOT, "capture/left-out.json"), "utf8")) as LeftOut;
  const { server, address } = await startServer();
  const browser = await chromium.launch();
  try {
    const first = await freshPage(browser, address, "registry", WINDOW);
    // The first page makes Vite compile the app.
    first.setDefaultTimeout(180_000);
    const registry = await readRegistry(first);
    await first.context().close();
    const screens = allScreens(registry, leftOut, ROOT);
    const wrong = mistakes(screens);
    if (wrong.length) throw new Error(`capture/screens is wrong:\n${wrong.join("\n")}`);
    const covered = completeness(everything(registry, floatingFiles(ROOT)), screens, leftOut);

    if (asked.list) {
      for (const { id, title, states } of screens)
        console.log(`${id}  ${title}  (${states.map((state) => state.id).join(", ")})`);
      console.log(`${screens.length} screens, ${screens.flatMap((screen) => screen.states).length} states`);
      sayCoverage(covered);
      return covered.missing.length ? 1 : 0;
    }

    const wanted = chosen(screens, only);
    const { taken, failures, loading, pictures } = await capture(browser, address, wanted);
    // With a screen missing nothing may leave the book: the one that failed keeps its old drawing.
    const full = !only && !failures.length;
    const drop = writeDrop(taken, { root: ROOT, folder: DROP, names: sheetNames(sheetFiles(ROOT)), full });
    for (const file of ["drop.json", ...[...drop.sheets, ...drop.icons].map((one) => one.file)]) {
      const found = privateIn(readFileSync(path.join(DROP, file), "utf8"), secrets);
      if (found.length)
        throw new Error(`target/design-capture/${file} has ${found.join(" and ")}. Nothing was written.`);
    }

    const tool = bookTool();
    let target = ROOT;
    if (asked.check) {
      target = path.join(DROP, "check");
      rmSync(target, { recursive: true, force: true });
      mkdirSync(path.join(target, BOOK), { recursive: true });
      if (existsSync(path.join(ROOT, BOOK)))
        cpSync(path.join(ROOT, BOOK), path.join(target, BOOK), { recursive: true });
    }
    const before = builtFiles(target);
    // Its rules come in the order the parts of the editor load; the capture keeps the order the book has.
    const editorSheet = () => {
      const file = path.join(target, BOOK, "styles/editor.css");
      return existsSync(file) ? readFileSync(file, "utf8") : "";
    };
    const editorBefore = editorSheet();
    const names = taken.map(({ screen }) => screen.id);
    const refused = takeIn(
      (some) => tool(target, "take", DROP, "--shelf", "built", ...(some ? ["--only", some.join(",")] : [])),
      names,
      full,
    );
    for (const { screen, why } of refused) if (screen) failures.push({ screen, why });
    // One private word keeps the whole page out, and then the book shows the older drawings of it.
    const out = new Set(refused.map(({ screen }) => screen?.split("/")[0]));
    const inBook = taken.filter(({ screen }) => !out.has(screen.id.split("/")[0]));
    // Colours, type and spacing are read from the code itself; no screen has to be drawn for them.
    const foundations = tool(target, "foundations", "--from", ROOT);
    if (!foundations.good) failures.push({ screen: "foundations", why: firstLine(foundations.said) });
    const did = changes(before, builtFiles(target), asked.check ? isSameFile : undefined);
    // A picture of a canvas is not the same on every computer.
    if (asked.check)
      for (const files of [did.new, did.changed, did.gone])
        files.splice(0, files.length, ...files.filter((file) => !file.startsWith("pictures/")));

    const moved = movedRule(editorBefore, editorSheet());

    const unlike = await prove(browser, inBook, pictures, (spot, file) => tool(target, "show", spot, "--out", file));

    const shots = taken.flatMap(({ screen, shots: mine }) =>
      mine.map((shot) => ({ spot: `${screen.id}/${shot.state}`, size: shot.html.length })),
    );
    console.log(`${taken.length} screens, ${shots.length} states, ${Math.round((Date.now() - started) / 1000)} s`);
    if (asked.check) {
      list("Not in the book", did.new);
      list("Not as in the book", did.changed);
      list("Only in the book", did.gone);
    } else {
      list("New", spots(did.new));
      list("Changed", spots(did.changed));
      list("Gone", spots(did.gone));
      if (foundations.good) console.log(foundations.said);
    }
    const largest = shots.toSorted((a, b) => b.size - a.size).slice(0, 10);
    list(
      "Largest",
      largest.map(({ spot, size }) => `${(size / 1024).toFixed(0)} KB  ${spot}`),
    );
    list("Not alike, see target/design-capture/unlike", unlike);
    list("In another order in styles/editor.css, from this rule on", moved ? [moved] : []);
    list("Drawn while something loads", loading.toSorted());
    list(
      "Not taken into the book",
      refused.filter(({ screen }) => !screen).map(({ why }) => why),
    );
    list(
      "Failed",
      failures.map(({ screen, why }) => `${screen}: ${why}`),
    );
    if (!only) sayCoverage(covered);
    const differs = asked.check && [did.new, did.changed, did.gone].some((files) => files.length);
    const bad = failures.length || refused.length || unlike.length || moved || differs;
    return bad || (!only && covered.missing.length) ? 1 : 0;
  } finally {
    await browser.close();
    await server.close();
  }
}

process.exitCode = await main();
