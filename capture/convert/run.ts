/**
 * Moves designs from canvas boards onto the design book's Coming Next shelf.
 *
 *   pnpm design:convert --sorted                         everything sorted.json wants
 *   pnpm design:convert --sorted --topic game-studio     one topic of it
 *   pnpm design:convert --sorted --at azure-view=<folder>  with that topic's boards from another folder
 *   pnpm design:convert <folder> [--topic <name>]        one folder; with a topic, what sorted.json says of it
 *     --boards A,B          only these boards
 *     --group "Title"       their pages stand in this group
 *     --pictures <folder>   files named by the last part of a canvas address
 *     --dry                 writes target/design-convert/ and nothing in the book
 *
 * Each board becomes a page of its own, so that each can be approved by itself; sorted.json names the exceptions.
 * It may run again: a page it wrote is replaced as long as nobody changed it. Ends with 1 when a page was stopped or a
 * board could not be drawn, or the book refused something.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { isBuiltPage, samplesOf, takeDrop, Written, writeDrop } from "./book.ts";
import { convert, type ConvertedPage, type Job } from "./convert.ts";
import { readPrivateWords, wordsBeside } from "./privacy.ts";
import { messageOf } from "./runtime.ts";
import { jobsOf, readSorted, type Asked } from "./sorted.ts";
import { openStage } from "./stage.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, "target/design-convert");

const { values, positionals } = parseArgs({
  // `pnpm design:convert -- <folder>` passes the `--` through.
  args: process.argv.slice(2).filter((argument, index) => index > 0 || argument !== "--"),
  options: {
    sorted: { type: "boolean", default: false },
    topic: { type: "string" },
    boards: { type: "string" },
    group: { type: "string" },
    pictures: { type: "string", multiple: true, default: [] },
    at: { type: "string", multiple: true, default: [] },
    dry: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

function jobs(): Job[] {
  const [folder, ...more] = positionals;
  if (more.length) throw new Error("Give one folder. Several boards go in --boards A,B");
  if (!folder && !values.sorted) throw new Error("Give a folder of boards, or --sorted");
  const boards = values.boards?.split(",").map((name) => name.trim().replace(/\.dc\.html$/, ""));
  const asked: Asked = {
    root: ROOT,
    topic: values.topic,
    boards,
    group: values.group,
    pictures: values.pictures.map((given) => path.resolve(given)),
    folders: Object.fromEntries(
      values.at.map((pair) => {
        const [, topic, at] = /^([\w-]+)=(.+)$/.exec(pair) ?? [];
        if (!topic || !at) throw new Error("--at is written topic=folder");
        return [topic, path.resolve(at)];
      }),
    ),
  };
  if (folder && !values.topic) {
    const at = path.resolve(folder);
    // `design/browser-tabs/project` is the topic browser-tabs.
    const name = path.basename(at) === "project" ? path.basename(path.dirname(at)) : path.basename(at);
    return [{ topic: name, folder: at, group: values.group, boards, pictures: asked.pictures }];
  }
  if (folder) asked.folders[values.topic!] = path.resolve(folder);
  return jobsOf(readSorted(), asked);
}

async function main(): Promise<boolean> {
  const wanted = jobs();
  if (!wanted.length) throw new Error("Nothing of this is wanted on Coming Next: see capture/convert/sorted.json");
  const samples = samplesOf(ROOT);
  const listed = readPrivateWords(process.env.OPENIDEA_PRIVATE_WORDS);
  const words = wordsBeside(listed, samples);
  if (!listed.length) console.log("There is no private list, so only the patterns are looked for.");
  const written = new Written(ROOT, OUT);
  let isWhole = true;
  const trouble = (line: string) => {
    isWhole = false;
    console.error(line);
  };

  const stage = await openStage(ROOT);
  try {
    for (const job of wanted) {
      const started = Date.now();
      console.log(`\n${job.topic}${job.group ? `, ${job.group}` : ""}`);
      try {
        // oxlint-disable-next-line no-await-in-loop -- one browser draws the topics in turn
        const { pages, stopped, failed, notes } = await convert(
          { ...job, samples: [...samples, ...(job.samples ?? [])] },
          stage,
          { words, isTaken: (page) => isBuiltPage(ROOT, page), say: (line) => console.log(`  ${line}`) },
        );
        for (const note of notes) console.log(`  · ${note}`);
        for (const failure of failed) trouble(`  not drawn: ${failure}`);
        for (const { page, why } of stopped) trouble([`  “${page}” was not written:`, ...why].join("\n    "));
        const free = pages.filter((page) => {
          const refusal = written.refusal(page.id);
          if (refusal) trouble(`  “${page.title}” was not written: ${refusal}`);
          return !refusal;
        });
        const refused = free.length ? hand(job, free, written) : [];
        for (const finding of refused) trouble(`  the book did not take ${finding}`);
        console.log(`  converted: ${tally(free)}, ${Math.round((Date.now() - started) / 1000)} s`);
      } catch (error) {
        trouble(`  ${messageOf(error)}`);
      }
    }
  } finally {
    await stage.close();
  }
  return isWhole;
}

/** Gives the pages to the book. Answers what it refused. */
function hand(job: Job, pages: ConvertedPage[], written: Written): string[] {
  // A topic can have several groups, each with pages of its own.
  const drop = path.join(OUT, "drop", job.topic, pages[0]!.id);
  writeDrop(drop, pages);
  if (values.dry) {
    console.log(`  written to ${path.relative(ROOT, drop)}, not into the book`);
    return [];
  }
  const ids = pages.map((page) => page.id);
  const { refused, said } = takeDrop(ROOT, drop, ids, written);
  for (const line of said) console.log(`  ${line}`);
  return refused;
}

function tally(pages: ConvertedPage[]): string {
  const frames = pages.flatMap((page) => page.frames);
  const states = frames.flatMap((frame) => frame.states);
  const bytes = states.reduce((sum, state) => sum + Buffer.byteLength(state.html), 0);
  return `${pages.length} pages, ${frames.length} frames, ${states.length} states, ${Math.round(bytes / 1024)} KB`;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  console.error(messageOf(error));
  process.exitCode = 1;
}
