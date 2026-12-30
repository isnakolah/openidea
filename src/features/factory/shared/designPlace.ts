/** Where a small window onto the canvas stands for a design, and what it shows of one that was built since. */
import { t, type tx as Tx } from "@/platform/i18n";
import type { AgentEntry, DesignBook, DesignPage, DesignShelf, Message, MessageDesign } from "@/platform/ipc";
import type { CanvasPlace } from "../design/canvasApi";
import { atSpot, isToChoose } from "../design/model";
import type { Placement } from "../design/place";

/** In a page and in the chat. */
export const WINDOW_HEIGHT = 258;
/** In the approve box. */
export const BOX_WINDOW_HEIGHT = 226;

export interface ShownDesign {
  start: CanvasPlace;
  /** The key of the design it stands at. */
  design: string;
  /** What that is called; `null` while nothing is known of it. */
  title: string | null;
  /** The name of the proposal that was built since and is this screen now. */
  since: string | null;
  /** It is in the book no more, and nothing came of it. */
  gone: boolean;
}

/** The whole line of a spot: the options beside each other, else the states of its frame. */
function lineOf(book: DesignBook, page: string, spot: string): CanvasPlace {
  const at = spot.includes("/") ? atSpot(book, spot) : undefined;
  return at && at.frame.option === null ? { at: "spot", spot: at.frame.id } : { at: "design", design: page };
}

/** What is shown for a page or a spot of it: itself, the built screen it became, or that it is gone. */
export function shownOf(book: DesignBook | null | undefined, spot: string, shelf: DesignShelf = "next"): ShownDesign {
  const [design = ""] = spot.split("/");
  const asked: CanvasPlace = spot === design ? { at: "design", design } : { at: "spot", spot };
  // Until the book is read it is taken to be there.
  if (!book) return { start: asked, design, title: null, since: null, gone: false };
  const titleOf = (id: string) => book.pages.find((p) => p.id === id)?.title ?? null;
  if (book.pages.some((p) => p.id === design && p.shelf === shelf))
    return { start: lineOf(book, design, spot), design, title: titleOf(design), since: null, gone: false };
  const left = book.left.find((l) => l.page === design);
  const became = left?.became[0];
  const screen = became?.split("/")[0] ?? design;
  if (!book.pages.some((p) => p.id === screen))
    return { start: asked, design, title: left?.title ?? null, since: null, gone: true };
  return {
    start: lineOf(book, screen, became ?? spot),
    design: screen,
    title: titleOf(screen),
    since: became === undefined ? null : left!.title,
    gone: false,
  };
}

/** Where a window over several designs starts: at all of them when they are a whole band in one line, else at the first. */
export function startOf(shown: readonly ShownDesign[], placement: Placement | null): CanvasPlace | null {
  const there = shown.filter((s) => !s.gone);
  const first = there[0] ?? shown[0];
  if (!first) return null;
  const band = placement?.designByKey.get(first.design)?.band;
  const all = band === undefined ? undefined : placement?.bandByKey.get(band);
  if (!all || there.length < 2 || all.lines[1] - all.lines[0] !== 1) return first.start;
  const keys = new Set(there.map((s) => s.design));
  const line = placement?.lines[all.lines[0]];
  return line?.designs.every((d) => keys.has(d)) && line.designs.length === keys.size
    ? { at: "band", band: all.key }
    : first.start;
}

/** The words behind the names of built screens, by design: which proposals they were. */
export function notesOf(shown: readonly ShownDesign[], tx: typeof Tx): ReadonlyMap<string, string> {
  const notes = new Map<string, string>();
  for (const { design, since: title } of shown) {
    if (title === null) continue;
    const before = notes.get(design);
    const note = tx`${title}, built since`;
    notes.set(design, before === undefined ? note : [before, note].join(t("factory.comma")));
  }
  return notes;
}

/** The designs that stand back in the approve box. */
export const fadedOf = (covered: readonly Pick<DesignPage, "id">[], off: ReadonlySet<string>): string[] =>
  covered.filter((p) => off.has(p.id)).map((p) => p.id);

/** The page whose choice waits for the person. */
export const choiceOf = (book: DesignBook | null | undefined, design: string): DesignPage | undefined =>
  book?.pages.find((p) => p.id === design && p.shelf === "next" && isToChoose(p));

// ---------------------------------------------------------------------------
// The session of a member

/** The last turn of a member's session. `toMs`: nothing it wrote is later; whoever has its name now may write on. */
export interface MemberTurn {
  member: string;
  fromMs: number;
  toMs: number;
}

/**
 * The design the factory's record has for a turn: the last message the member wrote in it carries it. `null` when
 * it wrote and none does, `undefined` when it wrote nothing.
 */
export function designInRecord(
  messages: Iterable<Pick<Message, "author" | "atMs" | "design">>,
  { member, fromMs, toMs }: MemberTurn,
): MessageDesign | null | undefined {
  let found: MessageDesign | null | undefined;
  for (const m of messages) {
    if (m.author !== member || m.atMs < fromMs || m.atMs > toMs) continue;
    found = m.design ?? found ?? null;
  }
  return found;
}

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

/** The steps that draw, offer or compare. Reading is none of them. */
const SHOWS = /(?:^|\W)(?:design_draw|design_offer|design_compare)$/;
/** "Drew page/frame/state, 300×344." and "Saved. 1 change to page/frame, state Usual." */
const DRAWN = /^(?:Drew|Saved\. (?:No change|\d+ changes?) to) ([^\s/,]+\/[^\s,]+),/m;

/** The place a step tells of; `null` for one that only read, failed, or names none. */
export function placeOfStep(step: ToolEntry): string | null {
  if (step.status !== "completed" || !SHOWS.test(step.attribution?.mcpTool ?? step.title)) return null;
  return DRAWN.exec(step.output ?? "")?.[1] ?? null;
}

/**
 * The design the last turn was about, read from its steps. Only for a turn that left no message in the factory's
 * record (`designInRecord`): an offer or a comparison names no place in its answer. `null` when it only read, or closed without
 * a word.
 */
export function designOfTurn(entries: readonly AgentEntry[]): string | null {
  const began = entries.findLastIndex((e) => e.type === "user" && !e.steered);
  const turn = entries.slice(began + 1);
  if (!turn.some((e) => e.type === "agent" && e.text.trim() !== "")) return null;
  return turn.reduce<string | null>((spot, e) => (e.type === "tool" ? (placeOfStep(e) ?? spot) : spot), null);
}
