/** Turns the boards of a group into pages: draws every state, keeps the ones worth it, shares out their styles. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { boardFile, boardName, importsOf, isBoardFile, readBoard, type Board } from "./board.ts";
import { freeId, layOut, slug, type CanvasFile, type Choice, type FrameLayout, type PageLayout } from "./layout.ts";
import type { Shot } from "./page.ts";
import { PictureFolder, Pictures, type Picture } from "./pictures.ts";
import { findPrivate } from "./privacy.ts";
import { messageOf } from "./runtime.ts";
import type { Stage } from "./stage.ts";
import { areaOf, chooseStates, planStates, type Click, type PlannedState } from "./states.ts";
import { fontsInMarkup, parseCss, shareStyles } from "./styles.ts";

/** The book does not show a drawing that is larger. */
const MOST_DRAWING = 512 << 10;

export interface Job {
  topic: string;
  /** The folder with the boards and perhaps `canvas.json`. */
  folder: string;
  /** The group of the pages. Without it each page of the canvas is a group. */
  group?: string;
  /** What the group is about. Each of its pages says it. */
  why?: string;
  /** Without them: every board of the folder. */
  boards?: string[];
  /** Folders of pictures, beside the boards' own. */
  pictures?: string[];
  /** Names that are samples in this topic: ticket prefixes, organisations, words in host names. */
  samples?: string[];
  /** Rows of the canvas, or single boards, that are ideas nobody has chosen. */
  ideas?: string[];
  /** Boards of which one is to be chosen. Each choice is one page. */
  choices?: Choice[];
  /** Boards that only show another one in some state, and which. */
  statesOf?: Record<string, string>;
  clicks?: Click[];
  /** Boards with more states than a frame takes: the area each further frame starts at, and its title. */
  parts?: Record<string, { from: string; title: string }[]>;
  /** The Built frame a board will be. */
  becomes?: Record<string, string>;
  /** A class that turns the boards dark. */
  outerClass?: string;
}

export interface ConvertedState {
  id: string;
  title: string;
  html: string;
  width?: number;
  height?: number;
}
export interface ConvertedFrame extends Omit<FrameLayout, "board"> {
  becomes?: string;
  states: ConvertedState[];
}
export interface ConvertedPage {
  id: string;
  title: string;
  group: string;
  rows: PageLayout["rows"];
  choice?: PageLayout["choice"];
  css: string;
  frames: ConvertedFrame[];
  pictures: Picture[];
}

export interface Converted {
  pages: ConvertedPage[];
  /** Pages that may not enter the book, and why. */
  stopped: { page: string; why: string[] }[];
  /** Boards or states that could not be drawn. */
  failed: string[];
  /** What was left out on purpose. */
  notes: string[];
}

export interface ConvertOptions {
  /** Words of the private list. */
  words?: string[];
  /** Ids of pages that are somebody else's. */
  isTaken?: (page: string) => boolean;
  say?: (line: string) => void;
}

interface Drawn {
  state: PlannedState;
  html: string;
  shot: Shot;
}
interface DrawnBoard {
  frame: FrameLayout;
  kept: Drawn[];
}

export async function convert(job: Job, stage: Pick<Stage, "draw">, options: ConvertOptions = {}): Promise<Converted> {
  const result: Converted = { pages: [], stopped: [], failed: [], notes: [] };
  const boards = readBoards(job);
  const shownBy = job.statesOf ?? {};
  const framed = wantedNames(job).filter((name) => !(name in shownBy));
  const laid = layOut(
    readCanvas(job.folder),
    framed.map((name) => boards[name]!),
    job,
  );
  for (const note of laid.dropped) {
    result.notes.push(`a note of the canvas is too long for a caption: “${note.slice(0, 60)}…”`);
  }

  const pictureFolder = new PictureFolder([job.folder, ...(job.pictures ?? [])]);
  const ids = new Set<string>();
  for (const page of laid.pages) {
    const wanted = pageId(job.topic, page.board);
    let id = freeId(wanted, ids);
    while (options.isTaken?.(id)) id = freeId(wanted, ids);
    options.say?.(`${page.group} › ${page.title}`);
    const drawn: DrawnBoard[] = [];
    for (const frame of page.frames) {
      const others = Object.keys(shownBy).filter((name) => shownBy[name] === frame.board);
      // oxlint-disable-next-line no-await-in-loop -- one stage draws one board at a time
      const made = await drawBoard(job, frame, boards, others, pictureFolder, stage, result);
      drawn.push(...made.filter(({ kept }) => kept.length));
    }
    finishPage({ job, page, id, drawn, pictureFolder, words: options.words ?? [], result });
  }
  return result;
}

/** Made of the topic and the board, never of a title: a board keeps its page when its words change. */
export const pageId = (topic: string, board: string): string => slug(`${topic}-${board}`, "page");

function wantedNames(job: Job): string[] {
  return (
    job.boards ??
    readdirSync(job.folder)
      .filter(isBoardFile)
      .map(boardName)
      .sort((one, other) => (one < other ? -1 : 1))
  );
}

/** The wanted boards and every board they show. */
function readBoards(job: Job): Record<string, Board> {
  const boards: Record<string, Board> = {};
  const open = [...wantedNames(job)];
  if (!open.length) throw new Error(`${job.topic}: there are no boards in ${job.folder}`);
  const absent: string[] = [];
  for (let name = open.pop(); name; name = open.pop()) {
    if (boards[name] || absent.includes(name)) continue;
    const file = path.join(job.folder, boardFile(name));
    if (!existsSync(file)) {
      absent.push(name);
      continue;
    }
    const board = readBoard(name, readFileSync(file, "utf8"));
    boards[name] = board;
    open.push(...importsOf(board));
  }
  if (absent.length) throw new Error(`${job.topic}: not in ${job.folder}: ${absent.sort().join(", ")}`);
  return boards;
}

function readCanvas(folder: string): CanvasFile | null {
  const file = path.join(folder, "canvas.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as CanvasFile) : null;
}

async function drawBoard(
  job: Job,
  frame: FrameLayout,
  boards: Record<string, Board>,
  shownBy: string[],
  pictures: PictureFolder,
  stage: Pick<Stage, "draw">,
  result: Converted,
): Promise<DrawnBoard[]> {
  const board = boards[frame.board]!;
  const drawn: Drawn[] = [];
  const states = planStates(board, { shownBy: shownBy.map((name) => boards[name]!), clicks: job.clicks });
  for (const state of states) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one stage draws one state at a time
      const shot = await stage.draw(
        {
          boards: withImports(board, boards),
          name: board.name,
          state,
          size: { width: frame.width, height: frame.height },
          outerClass: job.outerClass,
        },
        pictures,
      );
      if (shot) drawn.push({ state, html: fontsInMarkup(shot.html), shot });
    } catch (error) {
      result.failed.push(`${board.name}, ${state.title}: ${messageOf(error)}`);
      // The others would fail in the same way, one after the other.
      if (state === states[0]) break;
    }
  }
  const chosen = inParts(frame, chooseStates(drawn, Infinity).kept, job.parts?.[board.name]).map((part) => ({
    frame: part.frame,
    ...chooseStates(part.drawn),
  }));
  const kept = chosen.flatMap((part) => part.kept);
  const left = chosen.flatMap((part) => part.left);
  if (left.length) result.notes.push(`${board.name}: left out ${left.map(({ state }) => state.title).join(", ")}`);
  const said = (list: string[]) => [...new Set(list)].join(", ");
  const missing = said(kept.flatMap(({ shot }) => shot.missing));
  if (missing) result.notes.push(`${board.name}: a grey box for a picture that is not there: ${missing}`);
  const unresolved = said(kept.flatMap(({ shot }) => shot.unresolved));
  if (unresolved) result.notes.push(`${board.name}: nothing for ${unresolved}`);
  return chosen.map((part) => ({ frame: part.frame, kept: part.kept }));
}

/** The frames of a board: one, or one more from each area on that `parts` names. */
function inParts(frame: FrameLayout, drawn: Drawn[], parts: { from: string; title: string }[] = []) {
  const frames = [{ frame, drawn: [] as Drawn[] }];
  for (const one of drawn) {
    const next = parts[frames.length - 1];
    if (next && areaOf(one.state) === next.from) {
      frames.push({ frame: { ...frame, id: `${frame.id}-${next.from}`, title: next.title }, drawn: [] });
    }
    frames.at(-1)!.drawn.push(one);
  }
  if (drawn.length && frames.length <= parts.length)
    throw new Error(`${frame.board} has no part “${parts[frames.length - 1]!.from}”`);
  return frames;
}

/** Only the boards one needs travel to the page: a folder of them is many megabytes. */
function withImports(board: Board, boards: Record<string, Board>): Record<string, Board> {
  const needed: Record<string, Board> = {};
  const open = [board.name];
  for (let name = open.pop(); name; name = open.pop()) {
    if (needed[name]) continue;
    const one = boards[name]!;
    needed[name] = one;
    open.push(...importsOf(one));
  }
  return needed;
}

interface PageParts {
  job: Job;
  page: PageLayout;
  id: string;
  drawn: DrawnBoard[];
  pictureFolder: PictureFolder;
  words: string[];
  result: Converted;
}

function finishPage({ job, page, id, drawn, pictureFolder, words, result }: PageParts): void {
  const all = drawn.flatMap(({ kept }) => kept);
  if (!all.length) {
    result.stopped.push({ page: page.title, why: ["no board of it could be drawn"] });
    return;
  }
  if (page.choice && drawn.length < page.choice.options.length) {
    result.stopped.push({ page: page.title, why: ["an option of its choice could not be drawn"] });
    return;
  }
  const styles = shareStyles(
    all.map(({ shot }) => ({
      rules: parseCss(shot.css),
      used: { selectors: new Set(shot.used.selectors), media: new Set(shot.used.media) },
    })),
  );
  const pictures = new Pictures(pictureFolder);
  const own = new Map(all.map((one, index) => [one, styles.own[index]!]));
  const why: string[] = [];
  const attempt = <T>(where: string, work: () => T): T | undefined => {
    try {
      return work();
    } catch (error) {
      why.push(`${where}: ${messageOf(error)}`);
      return undefined;
    }
  };

  const css = attempt("its styles", () => pictures.inStyles(styles.page)) ?? "";
  const frames = drawn.map(({ frame: { board, ...frame }, kept }): ConvertedFrame => {
    const ids = new Set<string>();
    const becomes = job.becomes?.[board];
    const states = kept.map((one): ConvertedState => {
      const where = `${board}, ${one.state.title}`;
      const html = attempt(where, () => {
        for (const { name, base64 } of one.shot.pictures) pictures.keep(name, Buffer.from(base64, "base64"));
        return withStyle(one.html, pictures.inStyles(own.get(one)!));
      });
      const { width, height } = one.shot.size;
      if (html && Buffer.byteLength(html) > MOST_DRAWING) why.push(`${where}: its drawing is over 512 KB`);
      return {
        id: freeId(slug(one.state.title, "state"), ids),
        title: one.state.title,
        html: html ?? "",
        ...(width === frame.width ? {} : { width }),
        ...(height === frame.height ? {} : { height }),
      };
    });
    return { ...frame, ...(becomes ? { becomes } : {}), states };
  });

  const look = (where: string, text: string) => {
    for (const { kind, place } of findPrivate(text, { samples: job.samples, words })) {
      why.push(`${where}: ${kind} in ${place}`);
    }
  };
  const { question = "", options = [] } = page.choice ?? {};
  const said = [page.title, page.group, ...page.rows.map((row) => row.title), question];
  look("its titles", [...said, ...options.flatMap(({ title, tradeoff }) => [title, tradeoff])].join("\n"));
  look("its styles", css);
  drawn.forEach(({ frame }, index) => {
    const { title, caption, states } = frames[index]!;
    look(`${frame.board}, its title and caption`, `${title}\n${caption ?? ""}`);
    for (const state of states) look(`${frame.board}, ${state.title}`, `${state.title}\n${state.html}`);
  });

  if (why.length) result.stopped.push({ page: page.title, why: [...new Set(why)] });
  else {
    const rows = page.rows.filter((row) => frames.some((frame) => frame.row === row.id));
    const taken = [...pictures.taken.values()];
    const { title, group, choice } = page;
    result.pages.push({ id, title, group, rows, ...(choice ? { choice } : {}), css, frames, pictures: taken });
  }
  for (const address of pictures.missing) {
    result.notes.push(`${page.title}: a picture its styles name is not there: ${address.split("/").at(-1)}`);
  }
}

/** Puts a drawing's own styles where the book wants them: first inside the outer element. */
export function withStyle(html: string, css: string): string {
  if (!css) return html;
  const open = /^\s*<(?:[^>"]|"[^"]*")*>/.exec(html);
  if (!open) throw new Error("its drawing does not start with an element");
  return `${open[0]}<style>\n${css}</style>${html.slice(open[0].length)}`;
}
