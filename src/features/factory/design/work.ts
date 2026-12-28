/** Which designs the Work tab shows, where each stands, and what is shown of it now. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type {
  DesignBook,
  DesignBuilt,
  DesignBuiltFrame,
  DesignComment,
  DesignDifference,
  DesignFrame,
  DesignFrameState,
  DesignOption,
  DesignPage,
  FactorySnapshot,
  Proof,
  TaskCard,
  TaskDetail,
} from "@/platform/ipc";
import { isToChoose, sizeOf, stateOf } from "./model";
import { boundsOf, type Rect, type Size } from "./viewport";

/** From what is asked to what was built. A page without options goes from the brief to its design. */
export type WorkStep = "brief" | "options" | "chosen" | "built";

/** Options that nobody has answered; a mix is with the Designer. */
export const waits = (page: DesignPage) => isToChoose(page) && page.choice?.mix == null;

const BUILT = new Set<TaskCard["state"]>(["testing", "review", "needsYou", "done"]);

/** The candidate that can be looked at now: a sent back one is being built again. */
export const builtNow = (card: TaskCard | undefined): string | null =>
  card && BUILT.has(card.state) ? card.candidate : null;

/** What was found on the candidate that is built now; an earlier one says nothing about it. */
export const comparedNow = (page: DesignPage, card: TaskCard | undefined): DesignBuilt | null => {
  const now = builtNow(card);
  return now !== null && page.built?.candidate === now ? page.built : null;
};

/** What was found beside each other, and what the Tester named. */
export const differencesIn = (built: DesignBuilt): number =>
  built.frames.reduce((sum, f) => sum + f.differences.length, built.differences.length);

/** Two pictures have no elements to compare: how much of them differs, or that they have another size. */
export function pictureSaid({ was, now }: DesignDifference): string {
  const text = now ?? was ?? "";
  const share = /^([\d.]+)% of the picture$/.exec(text)?.[1];
  if (share) return tx`${share}% of the picture differs`;
  const [, designed, built] = /^another size, (.+) → (.+)$/.exec(text) ?? [];
  return designed && built ? tx`Another size: ${designed} → ${built}` : text;
}

/** Nothing is left to judge: it matches, or the person said it looks right. */
export const isRight = (built: DesignBuilt) => built.accepted || differencesIn(built) === 0;

/** The number of the task that builds it; a task of another copy of the project has none here. */
export const taskOf = (page: DesignPage): number | null => page.task?.number ?? null;

export const cardOf = (factory: FactorySnapshot | null | undefined, page: DesignPage): TaskCard | undefined => {
  const task = taskOf(page);
  if (task === null) return undefined;
  return factory?.cards.find((c) => c.id === task) ?? factory?.setAside.find((c) => c.id === task);
};

const optionFrames = (book: DesignBook, page: DesignPage, letter: string) =>
  book.frames.filter((f) => f.page === page.id && f.option === letter);

/** The drawings that are built: the chosen option's first, then those that belong to no option. */
export const chosenFrames = (book: DesignBook, page: DesignPage): DesignFrame[] => {
  const all = book.frames.filter((f) => f.page === page.id);
  if (!page.choice) return all;
  const { chosen } = page.choice;
  if (chosen === null) return [];
  return [...all.filter((f) => f.option === chosen), ...all.filter((f) => f.option === null)];
};

/** What was drawn before the options. */
export const sketchOf = (book: DesignBook, page: DesignPage): DesignFrame | undefined =>
  page.choice ? book.frames.find((f) => f.page === page.id && f.option === null) : undefined;

/** The designs of tasks and those with options, as the book has them; what waits for the person comes first. */
export const workPages = (book: DesignBook): DesignPage[] =>
  book.pages.filter((p) => p.task !== null || p.choice !== null).sort((a, b) => Number(waits(b)) - Number(waits(a)));

export const stepsOf = (page: DesignPage): readonly WorkStep[] =>
  page.choice ? ["brief", "options", "chosen", "built"] : ["brief", "chosen", "built"];

/** How far the design is. */
export function stepNow(book: DesignBook, page: DesignPage, card: TaskCard | undefined): WorkStep {
  if (isToChoose(page)) return "options";
  if (builtNow(card) !== null) return "built";
  return chosenFrames(book, page).length ? "chosen" : "brief";
}

export const isReached = (page: DesignPage, step: WorkStep, now: WorkStep) => {
  const steps = stepsOf(page);
  return steps.indexOf(step) <= steps.indexOf(now);
};

/** Where a frame's comments are, then those on the page as a whole. */
export const notesOn = (book: DesignBook, frames: readonly DesignFrame[], page?: string): DesignComment[] => {
  const ids = new Set(frames.map((f) => f.id));
  return book.comments
    .filter((c) => (c.frame === null ? c.page === page : ids.has(c.frame)))
    .sort((a, b) => a.number - b.number);
};

export interface OptionView {
  option: DesignOption;
  frames: DesignFrame[];
  notes: DesignComment[];
}

export const optionsOf = (book: DesignBook, page: DesignPage): OptionView[] =>
  (page.choice?.options ?? []).map((option) => {
    const frames = optionFrames(book, page, option.letter);
    return { option, frames, notes: notesOn(book, frames) };
  });

/** The latest picture of the candidate that is built now: what was compared, else what a check left. */
export function builtPicture(page: DesignPage, detail: TaskDetail | undefined, candidate: string): Proof | undefined {
  const digest = page.built?.candidate === candidate ? page.built.picture : null;
  const checks = (detail?.checks ?? []).filter((c) => c.candidate === candidate).flatMap((c) => c.proof);
  const said = (detail?.messages ?? []).filter((m) => m.candidate === candidate).flatMap((m) => m.proof);
  const pictures = [...said, ...checks].filter((p) => p.kind === "screenshot" && p.available);
  if (digest === null) return pictures.at(-1);
  return (
    pictures.find((p) => p.digest === digest) ?? {
      digest,
      kind: "screenshot",
      title: page.title,
      detail: null,
      momentMs: null,
      bytes: 0,
      available: true,
    }
  );
}

/** The factory writes the choice itself into the task under this name. */
const CHOICE_LINE = "Design of ";

/** What the screen has to say: the task's own lines, without the choice that came out of it. */
export const briefOf = (detail: TaskDetail) => detail.includes.filter((line) => !line.startsWith(CHOICE_LINE));

// ---------------------------------------------------------------------------
// States

/** Which state each frame shows, by the frame's id; the canvas and the Work tab show the same one. */
type StatesShown = Readonly<Record<string, string>>;

/** A frame in the state that is shown, with that state's size. */
export interface Shown extends Rect {
  frame: DesignFrame;
  /** Only a frame that could not be read has none. */
  state: DesignFrameState | undefined;
}

export function shownOf(frame: DesignFrame, states: StatesShown): Shown {
  const state = stateOf(frame, states[frame.id]);
  return { frame, state, x: frame.x, y: frame.y, ...sizeOf(frame, state) };
}

/** A note without a state is about the frame, whatever it shows. */
export const isOnState = (note: DesignComment, { frame, state }: Shown) =>
  note.frame === frame.id && (note.frameState === null || note.frameState === state?.id);

/** What the comparison found where the frame shows this state. */
export const builtFrameOf = (built: DesignBuilt | null, { frame, state }: Shown): DesignBuiltFrame | undefined =>
  built?.frames.find((f) => f.frame === frame.id && f.state === state?.id);

// ---------------------------------------------------------------------------
// Sizes

/** How far each one moves so that a state larger than its frame covers no neighbour. */
function pushed(shown: readonly Shown[], at: "x" | "y", size: "width" | "height"): Map<string, number> {
  const by = new Map<string, number>();
  for (const s of [...shown].sort((a, b) => a[at] - b[at])) {
    const before = shown.filter((o) => o !== s && o.frame[at] + o.frame[size] <= s.frame[at]);
    by.set(s.frame.id, Math.max(0, ...before.map((o) => (by.get(o.frame.id) ?? 0) + o[size] - o.frame[size])));
  }
  return by;
}

/** Several frames as they lie to each other, from their common corner. */
export function arranged(shown: readonly Shown[]): Size & { frames: Shown[] } {
  const right = pushed(shown, "x", "width");
  const down = pushed(shown, "y", "height");
  const placed = shown.map((s) => ({
    ...s,
    x: s.x + right.get(s.frame.id)!,
    y: s.y + down.get(s.frame.id)!,
  }));
  const area = boundsOf(placed) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    width: area.width,
    height: area.height,
    frames: placed.map((s) => ({ ...s, x: s.x - area.x, y: s.y - area.y })),
  };
}

/** Smaller than this a design can't be read: this share of its size, or for a wide one this width. */
const LEAST_SHARE = 0.75;
const LEAST_WIDTH = 360;

/** What a stage holds besides its designs, in pixels. */
export interface Around {
  /** Between the parts. */
  gap: number;
  /** The width of the words beside the designs, 0 without any. */
  words: number;
  /** The height of what stands under each design. */
  below: number;
}

export interface StageFit {
  scale: number;
  /** There is no room for the words beside the designs: they stand under them. */
  under: boolean;
  /** Nor for the designs beside each other. */
  stacked: boolean;
}

/**
 * How `parts` stand on the stage: at one scale, never enlarged, and never so small that they can't be
 * read. What does not fit then is scrolled to.
 */
export function stageFit(room: Size, parts: readonly Size[], { gap, words, below }: Around): StageFit {
  const widest = Math.max(0, ...parts.map((p) => p.width));
  const tallest = Math.max(0, ...parts.map((p) => p.height));
  if (!room.width || !room.height) return { scale: 1, under: false, stacked: false };
  if (!widest || !tallest) return { scale: 1, under: room.width < 2 * words + gap, stacked: false };
  const least = Math.min(LEAST_SHARE, LEAST_WIDTH / widest);
  const row = room.width - gap * (parts.length - 1);
  const all = parts.reduce((sum, p) => sum + p.width, 0);
  const beside = (row - (words && words + gap)) / all;
  const under = words > 0 && beside < least;
  const stacked = parts.length > 1 && row / all < least;
  const wide = stacked ? room.width / widest : under ? row / all : beside;
  const high = Math.max(least, (room.height - below) / tallest);
  return { scale: Math.min(1, wide, high), under, stacked };
}

// ---------------------------------------------------------------------------
// What is on screen

interface WorkUi {
  /** `null` shows the first one. */
  page: string | null;
  /** `null` shows how far it is. */
  step: WorkStep | null;
  /** The drawing of several that is shown large. */
  frame: string | null;
  /** The built screen a design started from is shown beside it, with what differs. */
  changes: boolean;
  /** `null` fits the stage. */
  zoom: number | null;
  /** The note that is answered. */
  note: string | null;
  /** The note that is pointed at, on the design or beside it. */
  lit: string | null;
}

const FRESH: WorkUi = {
  page: null,
  step: null,
  frame: null,
  changes: false,
  zoom: null,
  note: null,
  lit: null,
};

export const useWorkDesign = create<WorkUi>(() => FRESH);

export const showWorkPage = (page: string | null, step: WorkStep | null = null) =>
  useWorkDesign.setState({ ...FRESH, page, step });

export const showStep = (page: string, step: WorkStep) =>
  useWorkDesign.setState({ page, step, zoom: null, note: null, lit: null });

export const changeDraft = (page: string) => `design:change:${page}`;
export const backDraft = (page: string) => `design:back:${page}`;
