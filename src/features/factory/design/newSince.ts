/**
 * Which drawings are new since the person looked: a dot on their frames and on their rows in the list. Known by the
 * digest, per project, on this computer.
 */
import { create } from "zustand";
import { tx, useI18n } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { markFrames, onLookedAt, placementNow, type FrameMark } from "./canvasApi";
import type { PlacedFrame, Placement } from "./place";
import { useDesign } from "./state";

// ---------------------------------------------------------------------------
// The rules

/** So much of a digest tells the drawings of a book apart. */
const DIGEST = 12;
/** Drawings that are not in the book now stay known: another branch may have them. The oldest go first. */
export const MOST_GONE = 2000;

const short = (digest: string) => digest.slice(0, DIGEST);

/** The drawing on each placed frame, by the frame's key. One without a drawing is left out. */
function drawingsOn(book: DesignBook, placement: Placement): Map<string, string> {
  const bySpot = new Map(
    book.frames.flatMap((f) => f.states.map((s) => [`${f.id}/${s.id}`, s.digest] as [string, string | null])),
  );
  const drawings = new Map<string, string>();
  for (const { key, spot, role, built } of placement.frames) {
    const digest = role === "asBuilt" ? built?.digest : bySpot.get(spot);
    if (digest) drawings.set(key, short(digest));
  }
  return drawings;
}

const newFrames = (
  { frames }: Pick<Placement, "frames">,
  drawings: ReadonlyMap<string, string>,
  seen: ReadonlySet<string>,
): PlacedFrame[] =>
  frames.filter(({ key }) => {
    const drawing = drawings.get(key);
    return drawing !== undefined && !seen.has(drawing);
  });

/** The rows with something new. A built screen shown again above its proposal is the row of the original. */
const newDesigns = (frames: readonly PlacedFrame[]): Set<string> =>
  new Set(frames.filter((f) => f.again === null).map((f) => f.design));

/** What is kept of `seen`: all that is in the book, and the last ones that no longer are. */
export function kept(seen: ReadonlySet<string>, drawings: ReadonlyMap<string, string>): Set<string> {
  const now = new Set(drawings.values());
  const gone = [...seen].filter((d) => !now.has(d));
  const old = new Set(gone.slice(0, Math.max(0, gone.length - MOST_GONE)));
  return new Set([...seen].filter((d) => !old.has(d)));
}

// ---------------------------------------------------------------------------
// Kept on this computer

const KEY = "openidea.factory.designSeen";
/** The projects it is kept for; the one opened longest ago goes. */
export const MOST_PROJECTS = 10;

const keyOf = (project: string) => `${KEY}:${project}`;

/** `null` on the first day. */
function read(project: string): Set<string> | null {
  try {
    const text = localStorage.getItem(keyOf(project));
    return text === null ? null : new Set(text.split(" ").filter(Boolean));
  } catch {
    return null;
  }
}

function projects(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => typeof p === "string") : [];
  } catch {
    return [];
  }
}

function write(project: string, seen: ReadonlySet<string>): void {
  try {
    localStorage.setItem(keyOf(project), [...seen].join(" "));
  } catch {
    // Without storage it lasts as long as the window.
  }
}

/** Puts the project first, and lets go of what is kept for those past the last. */
function touch(project: string): void {
  const before = projects();
  if (before[0] === project) return;
  const all = [project, ...before.filter((p) => p !== project)];
  try {
    for (const old of all.slice(MOST_PROJECTS)) localStorage.removeItem(keyOf(old));
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, MOST_PROJECTS)));
  } catch {
    // Nothing is kept then.
  }
}

// ---------------------------------------------------------------------------
// The window

const NONE: ReadonlySet<string> = new Set();
const useNew = create<{ designs: ReadonlySet<string> }>(() => ({ designs: NONE }));

/** The keys of the designs (`PlacedDesign.key`) with a drawing that is new since the person looked. */
export const useNewDesigns = (): ReadonlySet<string> => useNew((s) => s.designs);

function show(frames: readonly PlacedFrame[]): void {
  const mark: FrameMark = { look: "dot", tip: tx("New since you looked") };
  markFrames("new", new Map(frames.map((f) => [f.key, mark])));
  const designs = newDesigns(frames);
  const before = useNew.getState().designs;
  if (designs.size !== before.size || [...designs].some((d) => !before.has(d))) useNew.setState({ designs });
}

export function startNewSince(): () => void {
  let project: string | null = null;
  let seen: ReadonlySet<string> = NONE;
  let drawings: ReadonlyMap<string, string> = new Map();

  const update = () => {
    const { book } = useDesign.getState();
    const placement = book ? placementNow() : null;
    const here = projectIdentity(useProject.getState().project);
    if (!book || !placement || here === null) {
      project = null;
      drawings = new Map();
      return show([]);
    }
    drawings = drawingsOn(book, placement);
    if (project !== here) {
      project = here;
      touch(here);
      const had = read(here);
      seen = had ?? new Set(drawings.values());
      if (!had) write(here, seen);
    }
    show(newFrames(placement, drawings, seen));
  };

  const looked = ({ key }: PlacedFrame) => {
    const drawing = drawings.get(key);
    if (project === null || drawing === undefined || seen.has(drawing)) return;
    // Another window of the project may have written meanwhile.
    seen = kept(new Set([...seen, ...(read(project) ?? []), drawing]), drawings);
    write(project, seen);
    update();
  };

  const offs = [
    useDesign.subscribe((s, before) => {
      if (s.book !== before.book) update();
    }),
    useI18n.subscribe(update),
    onLookedAt(looked),
  ];
  update();
  return () => {
    offs.forEach((off) => off());
    show([]);
  };
}
