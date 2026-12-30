/** What was built from a design, held beside it. */
import { t, tx } from "@/platform/i18n";
import type { DesignBook, DesignBuilt, DesignDifference, DesignPage, FactorySnapshot, TaskCard } from "@/platform/ipc";
import { clockOrDay } from "../shared/format";
import { taskName } from "../shared/names";
import type { PlacedFrame } from "./place";
import { placementOf } from "./placement";
import { differencesText, numberOf } from "./standing";
import { pictureSaid } from "./work";

type Known = Pick<FactorySnapshot, "cards" | "setAside"> | null | undefined;

const BUILT = new Set<TaskCard["state"]>(["testing", "review", "needsYou", "done"]);

/** The candidate that can be looked at now: a sent back one is being built again. */
const builtNow = (card: TaskCard): string | null => (BUILT.has(card.state) ? card.candidate : null);

/** The card of the task that builds it; a task of another copy of the project has none here. */
const cardOf = (factory: Known, page: DesignPage): TaskCard | undefined => {
  const task = page.task?.number;
  if (task === undefined) return undefined;
  return factory?.cards.find((c) => c.id === task) ?? factory?.setAside.find((c) => c.id === task);
};

/**
 * What was found on the candidate that is built now; an earlier one says nothing about it. A task that is not on
 * the board any more has no later one.
 */
const comparedNow = ({ built }: DesignPage, card: TaskCard | undefined): DesignBuilt | null =>
  !card || builtNow(card) === built?.candidate ? built : null;

/** What was found beside each other, and what the Tester named. */
const differencesIn = (built: DesignBuilt): number =>
  built.frames.reduce((sum, f) => sum + f.differences.length, built.differences.length);

/** Nothing is left to judge: it matches, or the person said it looks right. */
const isRight = (built: DesignBuilt) => built.accepted || differencesIn(built) === 0;

interface BuiltFacts {
  page: DesignPage;
  /** What was found; `null` when what is shown is not what is built now. */
  compared: DesignBuilt | null;
  /** The task that takes an answer. */
  card: TaskCard | undefined;
  /** In words: what differs between the pictures, and what the Tester named. */
  said: string[];
  /** Element by element, where the screen was captured. */
  elements: DesignDifference[];
  /** How many differ in this state. */
  count: number;
  /** Under the frame. */
  text: string;
  /** The person can still say that it looks right. */
  toJudge: boolean;
  /** It is with its task, and not with the Builder already. */
  canSendBack: boolean;
}

/** What one frame of "As built" says; `null` for every other frame. */
export function builtFacts(book: DesignBook, placed: PlacedFrame, factory: Known): BuiltFacts | null {
  const page = book.pages.find((p) => p.id === placed.design);
  if (placed.role !== "asBuilt" || !page?.built) return null;
  const card = cardOf(factory, page);
  const compared = comparedNow(page, card);
  const found = compared?.frames.find((f) => f.frame === placed.frame && f.state === placed.state)?.differences ?? [];
  // The Tester names no state: its words stand at the first one, as its picture does.
  const { designByKey, frameByKey } = placementOf(book);
  const first = designByKey.get(page.id)?.frames.find((key) => frameByKey.get(key)?.role === "asBuilt");
  const words = first === placed.key ? (compared?.differences ?? []) : [];
  const said = [...found.filter((d) => d.kind === "picture").map(pictureSaid), ...words];
  const count = found.length + words.length;
  const isSentBack = card?.state === "building" && card.candidate === page.built.candidate;
  return {
    page,
    compared,
    card,
    said,
    elements: found.filter((d) => d.kind !== "picture"),
    count,
    text: !compared
      ? isSentBack
        ? tx("Sent back, being built again")
        : tx("Not compared yet")
      : compared.accepted
        ? tx("You said it looks right")
        : count === 0
          ? t("factory.built.matches")
          : differencesText(count),
    toJudge: compared !== null && card !== undefined && !isRight(compared),
    canSendBack: compared !== null && card !== undefined,
  };
}

/** Behind "As built": the task, and when it was compared. */
export function builtLine(page: DesignPage): string | null {
  if (!page.built) return null;
  const number = numberOf(page);
  return [number === null ? null : taskName(number), clockOrDay(page.built.atMs)].filter(Boolean).join(", ");
}

export const backDraft = (page: string) => `design:back:${page}`;
