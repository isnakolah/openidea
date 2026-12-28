/** Hands converted pages to the book, and knows which pages on Coming Next are still as the converter left them. */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ConvertedPage } from "./convert.ts";
import { slug } from "./layout.ts";

const BOOK = ".openidea/design";

/** The names of samples the book accepts already. */
export function samplesOf(root: string): string[] {
  const file = path.join(root, BOOK, "book.json");
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")) as { samples?: string[] }).samples ?? [];
}

/** A page on Built keeps its id, so a converted one needs another. */
export const isBuiltPage = (root: string, page: string): boolean => existsSync(path.join(root, BOOK, "built", page));

/** Remembers what each page was like when the converter wrote it. */
export class Written {
  readonly #root: string;
  readonly #file: string;
  readonly #pages: Record<string, string>;

  constructor(root: string, folder: string) {
    this.#root = root;
    this.#file = path.join(folder, "written.json");
    this.#pages = existsSync(this.#file)
      ? (JSON.parse(readFileSync(this.#file, "utf8")) as Record<string, string>)
      : {};
  }

  /** Why a page may not be written again, or null when it may. */
  refusal(page: string): string | null {
    const now = this.#digest(page);
    if (now === null || now === this.#pages[page]) return null;
    return this.#pages[page]
      ? "somebody changed it since it was converted. Remove the page to convert it again"
      : "the book has a page of this name that was not converted here";
  }

  note(pages: string[]): void {
    for (const page of pages) {
      const digest = this.#digest(page);
      if (digest) this.#pages[page] = digest;
    }
    mkdirSync(path.dirname(this.#file), { recursive: true });
    writeFileSync(this.#file, `${JSON.stringify(this.#pages, null, 2)}\n`);
  }

  /** One digest over every file of a page, its comments too. Null when the book has no such page. */
  #digest(page: string): string | null {
    const folder = path.join(this.#root, BOOK, "next", page);
    if (!existsSync(folder)) return null;
    const hash = createHash("sha256");
    const files = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
    for (const file of files.sort()) {
      hash
        .update(`${file}\0`)
        .update(readFileSync(path.join(folder, file)))
        .update("\0");
    }
    return hash.digest("hex");
  }
}

/** Writes the folder `openidea-design take` reads: `drop.json` and every file it names. */
export function writeDrop(folder: string, pages: ConvertedPage[]): void {
  rmSync(folder, { recursive: true, force: true });
  const put = (file: string, content: string | Buffer): string => {
    const target = path.join(folder, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    return file;
  };
  const pictures = new Map(pages.flatMap((page) => page.pictures.map((picture) => [picture.name, picture] as const)));
  const drop = {
    full: false,
    pages: pages.map(({ id, title, group, rows, choice, css }) => ({
      id,
      title,
      group: { id: slug(group, "group"), title: group },
      ownStyles: true,
      rows,
      ...(choice ? { choice } : {}),
      ...(css ? { css: put(`${id}/page.css`, css) } : {}),
    })),
    frames: pages.flatMap((page) =>
      page.frames.map(({ id, states, ...frame }) => ({
        id: `${page.id}/${id}`,
        ...frame,
        states: states.map(({ html, ...state }) => ({
          ...state,
          file: put(`${page.id}/${id}.${state.id}.html`, html),
        })),
      })),
    ),
    sheets: [],
    icons: [],
    pictures: [...pictures.values()].map(({ name, bytes }) => ({ name, file: put(`pictures/${name}`, bytes) })),
    fonts: [],
    entries: [],
  };
  put("drop.json", `${JSON.stringify(drop, null, 2)}\n`);
}

/** What `openidea-design take` answers: its text, and whether it took everything. */
export interface Answer {
  text: string;
  good: boolean;
}

const REFUSED = "Not taken: ";

function askTake(root: string, folder: string): Answer {
  const crate = ["run", "-q", "-p", "ide-design", "--bin", "openidea-design", "--"];
  const done = spawnSync("cargo", [...crate, "take", folder, "--shelf", "next"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (done.error) throw done.error;
  return { text: done.stdout, good: done.status === 0 };
}

export interface Handed {
  /** Where and why, for each thing the book refused. The rest is in the book. */
  refused: string[];
  /** What else it said. */
  said: string[];
}

/** Lets `ide-design` take the pages of a drop into the book, since it alone writes there, and notes those that went in. */
export function takeDrop(root: string, folder: string, pages: string[], written: Written, ask = askTake): Handed {
  let answer: Answer;
  try {
    answer = ask(root, folder);
  } finally {
    // The book itself shows what went in: a new page that was refused is not there, and an older one is as it was noted.
    written.note(pages);
  }
  const lines = answer.text.split("\n").filter((line) => line.trim());
  const refused = lines.filter((line) => line.startsWith(REFUSED)).map((line) => line.slice(REFUSED.length));
  if (!answer.good && !refused.length) throw new Error("the book did not take the pages, and did not say why");
  return { refused, said: lines.filter((line) => !line.startsWith(REFUSED)) };
}
