/** Which designs the Work tab shows, where each stands, and what is shown of it now. */
import { create } from "zustand";
import type {
  DesignBook,
  DesignBuilt,
  DesignComment,
  DesignFrame,
  DesignOption,
  DesignPage,
  FactorySnapshot,
  Proof,
  TaskCard,
  TaskDetail,
} from "@/platform/ipc";
import { isToChoose } from "./model";
import { boundsOf, type Size } from "./viewport";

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

export const cardOf = (factory: FactorySnapshot | null | undefined, page: DesignPage): TaskCard | undefined =>
  page.task === null
    ? undefined
    : (factory?.cards.find((c) => c.id === page.task) ?? factory?.setAside.find((c) => c.id === page.task));

const optionFrames = (book: DesignBook, page: DesignPage, letter: string) =>
  book.frames.filter((f) => f.page === page.id && f.option === letter);

/** The drawings that are built: the chosen option's, or all of a page that has no options. */
export const chosenFrames = (book: DesignBook, page: DesignPage): DesignFrame[] => {
  if (!page.choice) return book.frames.filter((f) => f.page === page.id);
  return page.choice.chosen === null ? [] : optionFrames(book, page, page.choice.chosen);
};

/** What was drawn before the options. */
export const sketchOf = (book: DesignBook, page: DesignPage): DesignFrame | undefined =>
  page.choice ? book.frames.find((f) => f.page === page.id && f.option === null) : undefined;

/** The designs of tasks and those with options, as the book has them; what waits for the person comes first. */
export const workPages = (book: DesignBook): DesignPage[] =>
  book.pages
    .filter((p) => p.task !== null || p.choice !== null)
    .sort((a, b) => Number(waits(b)) - Number(waits(a)));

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
// Sizes

/** Room between two designs on the stage. */
const STAGE_GAP = 48;
const LEAST = 0.2;

/** Several frames as they lie to each other, from their common corner. */
export function arranged(
  frames: readonly DesignFrame[],
): Size & { frames: { frame: DesignFrame; x: number; y: number }[] } {
  const area = boundsOf(frames) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    width: area.width,
    height: area.height,
    frames: frames.map((frame) => ({ frame, x: frame.x - area.x, y: frame.y - area.y })),
  };
}

/** The one scale at which `parts` fit beside each other, never enlarged. `beside` and `below` keep their size. */
export function stageScale(room: Size, parts: readonly Size[], beside = 0, below = 0): number {
  const width = parts.reduce((sum, p) => sum + p.width, 0);
  const height = Math.max(0, ...parts.map((p) => p.height));
  if (!width || !height || !room.width || !room.height) return 1;
  const gaps = STAGE_GAP * (parts.length - 1) + (beside && beside + STAGE_GAP);
  return Math.min(1, Math.max(LEAST, Math.min((room.width - gaps) / width, (room.height - below) / height)));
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
  /** `null` fits the stage. */
  zoom: number | null;
  note: string | null;
}

const FRESH: WorkUi = { page: null, step: null, frame: null, zoom: null, note: null };

export const useWorkDesign = create<WorkUi>(() => FRESH);

export const showWorkPage = (page: string | null, step: WorkStep | null = null) =>
  useWorkDesign.setState({ ...FRESH, page, step });

export const showStep = (page: string, step: WorkStep) =>
  useWorkDesign.setState({ page, step, zoom: null, note: null });

export const changeDraft = (page: string) => `design:change:${page}`;
export const backDraft = (page: string) => `design:back:${page}`;
