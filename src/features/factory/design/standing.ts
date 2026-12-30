/** Where a design of Coming Next stands, and its feature, in words, and what comes next for them. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { DesignBook, DesignPage, DesignStanding } from "@/platform/ipc";
import { copyText, type IconName, type StatusKind } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { withNames } from "../shared/names";
import type { Tone } from "../shared/ui";
import { takeBack } from "./approve";
import { wantedPages, type Feature, type Wanted } from "./features";
import { framesOn, isToChoose, lettersOf, screenOf } from "./model";
import type { PlacedFrame } from "./place";
import { placementOf } from "./placement";
import { capture, goTo, openPage, sayWhyOff, useDesign } from "./state";

export interface Standing {
  text: string;
  icon: StatusKind;
  tone: Tone;
}

const LOOKS: Record<DesignStanding, Omit<Standing, "text">> = {
  drawn: { icon: "neutral", tone: "quiet" },
  offered: { icon: "needsYou", tone: "accent" },
  chosen: { icon: "todo", tone: "neutral" },
  task: { icon: "waiting", tone: "neutral" },
  building: { icon: "progress", tone: "accent" },
  built: { icon: "done", tone: "success" },
};

/** The story a design is in; for a design of a big one not the sub-task that builds it. */
export const numberOf = (page: DesignPage): number | null => page.approval?.story ?? page.task?.number ?? null;

/** Approved while there is no factory: the approval waits with the project. */
export const isKept = (page: DesignPage): boolean => page.approval?.kept === true;

/** A task of another copy of the project is for this design. */
export const isElsewhere = (page: DesignPage): boolean =>
  page.standing === "task" && !isKept(page) && numberOf(page) === null;

/** What the capture found that is not as drawn, and nobody accepted. */
export const differencesOf = (page: DesignPage): number => page.differences ?? 0;

/** Until a Builder has picked the story up. */
const canTakeBack = (page: DesignPage): boolean => page.approval?.canTakeBack === true;

const builtWords = (number: number | string, count: number) =>
  count === 0
    ? tx`Built by #${number}`
    : count === 1
      ? tx`Built by #${number}, 1 difference`
      : tx`Built by #${number}, ${count} differences`;

function words(page: DesignPage): string {
  const { standing, choice } = page;
  const number = numberOf(page);
  switch (standing) {
    case "offered":
      return tx("Waits for your choice");
    case "chosen":
      return tx`${choice?.chosen ?? ""} is chosen`;
    case "task":
      if (isKept(page)) return tx("Approved, waits for the factory");
      return number === null ? tx("A task of another copy") : tx`Approved: #${number}`;
    case "building":
      return tx`Being built by #${number ?? ""}`;
    case "built":
      return differencesOf(page)
        ? builtWords(number ?? "", differencesOf(page))
        : tx`Built by #${number ?? ""}. Waits for the capture`;
    default:
      return tx("Drawn");
  }
}

/** On Built nothing is said: everything there is as the product is. */
export const standingOf = (page: DesignPage): Standing => ({
  text: page.standing === null ? "" : withNames(words(page)),
  ...LOOKS[page.standing ?? "drawn"],
});

/** As `standingOf`, and that a design has no drawing. */
export const standingIn = (book: DesignBook, page: DesignPage): Standing =>
  page.standing === "drawn" && undrawn(book, page) ? { text: tx("Not drawn yet"), ...LOOKS.drawn } : standingOf(page);

const counted = (count: number, one: string, more: string) => (count === 1 ? one : more);

export const designsText = (count: number) => counted(count, tx("1 design"), tx`${count} designs`);
export const differencesText = (count: number) => counted(count, tx("1 difference"), tx`${count} differences`);
export const featuresText = (count: number) => counted(count, tx("1 feature"), tx`${count} features`);
export const waitText = (count: number) =>
  counted(count, tx`${count} waits for your choice`, tx`${count} wait for your choice`);

const having = (pages: readonly DesignPage[], standing: DesignStanding) =>
  pages.filter((p) => p.standing === standing && !isElsewhere(p));

const allDifferences = (pages: readonly DesignPage[]) => pages.reduce((n, p) => n + differencesOf(p), 0);

/** Where a feature stands: what waits for the person first, then what is under way. */
export function standingOfFeature({ pages }: Pick<Feature, "pages">): Standing {
  const [offered, building, approved, built] = (["offered", "building", "task", "built"] as const).map((s) =>
    having(pages, s),
  ) as [DesignPage[], DesignPage[], DesignPage[], DesignPage[]];
  if (offered.length) return { text: waitText(offered.length), ...LOOKS.offered };
  if (building.length) {
    const count = building.length;
    return { text: counted(count, tx`${count} is being built`, tx`${count} are being built`), ...LOOKS.building };
  }
  if (approved.length) return standingOf(approved.find((p) => !isKept(p)) ?? approved[0]!);
  if (pages.length && built.length === pages.length)
    return { text: withNames(builtWords(numberOf(built[0]!) ?? "", allDifferences(built))), ...LOOKS.built };
  return { text: designsText(pages.length), ...LOOKS.drawn };
}

/** "2", and "1/2" once one of them is being built or built. */
export function countOf({ pages }: Pick<Feature, "pages">): string {
  const built = having(pages, "built").length;
  return built || having(pages, "building").length ? `${built}/${pages.length}` : String(pages.length);
}

/** What stands beside the words of a feature. */
export function besideFeature({ pages }: Pick<Feature, "pages">): string | null {
  const [built, total] = [having(pages, "built").length, pages.length];
  if (built === total && total > 0) return allDifferences(pages) ? null : designsText(total);
  if (built || having(pages, "building").length) return tx`${built} of ${total} built`;
  if (having(pages, "offered").length) return designsText(total);
  const approved = having(pages, "task").filter((p) => !isKept(p));
  return approved.length && approved.every(canTakeBack) ? tx("Waits to be picked up") : null;
}

/** The kinds the list counts and filters by. */
export type Show = "ready" | "offered" | "approved" | "building" | "built";

export const SHOWS: readonly { show: Show; label: string; icon: StatusKind }[] = [
  { show: "ready", label: "Can be approved", icon: LOOKS.drawn.icon },
  { show: "offered", label: "Waits for you", icon: LOOKS.offered.icon },
  { show: "approved", label: "Approved", icon: LOOKS.task.icon },
  { show: "building", label: "Being built", icon: LOOKS.building.icon },
  { show: "built", label: "Built", icon: LOOKS.built.icon },
];

/** The kind of a design; `null` for one that is not drawn or can't be read. */
export function showOf(book: DesignBook, page: DesignPage): Show | null {
  switch (page.standing) {
    case "offered":
    case "building":
    case "built":
      return page.standing;
    case "task":
      return "approved";
    default:
      return blockedBy(book, page) ? null : "ready";
  }
}

// ---------------------------------------------------------------------------
// What stands in the way of an approval

export interface Blocked {
  /** In the list of what is left out. */
  reason: string;
  /** As a sentence of its own. */
  said: string;
  /** What the person can do about it. */
  step: NextStep | null;
}

const openStep = (page: DesignPage): NextStep => ({
  label: tx("Open"),
  icon: "arrow-right",
  run: () => openPage(page.id),
});

/** Goes to a design, at the first of its frames that `is` one; that frame, when there is one. */
function openAt(page: string, is: (frame: PlacedFrame) => boolean): PlacedFrame | undefined {
  openPage(page);
  const { book } = useDesign.getState();
  if (!book) return undefined;
  const { designByKey, frameByKey } = placementOf(book);
  const at = designByKey
    .get(page)
    ?.frames.map((key) => frameByKey.get(key)!)
    .find(is);
  if (at) goTo({ at: "spot", spot: at.key }, { choose: true });
  return at;
}

const chooseStep = (page: DesignPage): NextStep => ({
  label: tx("Choose"),
  icon: "scale",
  look: "word",
  run: () => void openAt(page.id, (f) => f.role === "option"),
});

/** The first frame without a drawing, or the page itself when it has no frame. */
const undrawn = (book: DesignBook, page: DesignPage) => {
  const frames = framesOn(book, page);
  return frames.length ? frames.find((f) => !f.states.length || f.states.some((s) => s.digest === null)) : page;
};

/** Why a design can't be approved, in the factory's own order (`design/task.rs`). */
export function blockedBy(book: DesignBook, page: DesignPage): Blocked | null {
  const same = (reason: string, step: NextStep | null): Blocked => ({ reason, said: reason, step });
  if (page.problem !== null) return same(tx("This page can't be read. Nothing on it was changed."), openStep(page));
  if (isToChoose(page))
    return {
      reason: tx("Choose an option first"),
      said: tx("Choose an option first."),
      step: chooseStep(page),
    };
  if (undrawn(book, page)) return same(tx("Has no drawing yet"), openStep(page));
  const number = numberOf(page);
  if (page.standing === "built") return same(withNames(tx`Built by #${number ?? ""} already`), null);
  if (page.standing === "task" || page.standing === "building") {
    if (isKept(page)) return same(standingOf(page).text, null);
    if (number !== null) return same(withNames(tx`Approved: #${number} already`), null);
  }
  return null;
}

/** Answers a press on Approve where nothing can be approved: the first reason, and its step. */
export function sayBlocked(page: DesignPage, { said, step }: Blocked) {
  notifications().notify({
    level: "warning",
    key: "factory.design.blocked",
    title: page.title,
    body: said,
    verbatim: true,
    userInitiated: true,
    system: false,
    actions: step ? [{ label: step.label, run: () => step.run(null) }] : [],
  });
}

// ---------------------------------------------------------------------------
// The next steps

export interface NextStep {
  label: string;
  /** Its name where nothing beside it says what it is about. */
  alone?: string;
  icon: IconName;
  /** The action that does the same from the keyboard. */
  action?: string;
  /** In the head: an icon, the word, or the word as the main button. */
  look?: "word" | "primary";
  /** What it does, in one line. */
  tip?: string;
  /** Why it can't be done yet. */
  why?: string;
  /**
   * `from`: the button that was pressed; what opens is placed at it and gives the keyboard back to it.
   * `toList`: without a button, the list takes the keyboard afterwards.
   */
  run: (from: HTMLElement | null, toList?: boolean) => void;
}

/** What a button of a step says beside its name: why it can't be done, else what it does. */
export const stepTip = ({ label, tip, why }: NextStep): string => [label, why ?? tip].filter(Boolean).join("\n");

/** A step that is off says why. */
export const pressStep = ({ why, run }: NextStep, from: HTMLElement) =>
  why === undefined ? run(from) : sayWhyOff(why);

/** One approval at a time, so that the board keeps the order of the list. */
export const approvingNow = () => tx("Designs are being approved. Wait until that is done.");
export const anotherCopy = () => tx("Another copy of this project has a task for this design.");

const busy = () => (useDesign.getState().approving ? approvingNow() : undefined);

/** Opens the box for what is wanted, or says why none of it can be approved. */
export function askApproval(wanted: Wanted, anchor: HTMLElement | null, toList = false) {
  const { book, approving } = useDesign.getState();
  const pages = book ? wantedPages(book, wanted) : [];
  if (!book || !pages.length) return;
  if (approving) return sayWhyOff(approvingNow());
  const blocked = pages.map((page) => ({ page, by: blockedBy(book, page) }));
  const [first] = blocked;
  if (first?.by && blocked.every(({ by }) => by)) return sayBlocked(first.page, first.by);
  useDesign.setState({ view: "canvas", making: { ...wanted, anchor, toList } });
}

const approveStep = (wanted: Wanted, over: Partial<NextStep> = {}): NextStep => ({
  label: tx("Approve"),
  icon: "check",
  action: "factory.design.makeTask",
  why: busy(),
  run: (anchor, toList) => askApproval(wanted, anchor, toList),
  ...over,
});

/** Each story goes back as a whole. */
const takeBackStep = (title: string, pages: readonly DesignPage[]): NextStep => ({
  label: tx("Take Back the Approval"),
  icon: "undo",
  why: busy(),
  run: () => void takeBack(title, [...new Set(pages.flatMap((p) => p.approval?.id ?? []))]),
});

const storyStep = (number: number): NextStep => ({
  label: tx("Open the Story"),
  icon: "open-in-tool-window",
  run: () => openTask(number),
});

/** Goes to the first state that was not built as it is drawn, under its design, where its differences are. */
function openDifferences({ id, built }: DesignPage) {
  const seen = built?.frames.find((f) => f.differences.length > 0);
  openAt(id, (f) => f.role === "asBuilt" && (!seen || (f.frame === seen.frame && f.state === seen.state)));
}

const compareStep = (page: DesignPage): NextStep => ({
  label: tx("Compare with What Was Built"),
  icon: "diff",
  run: () => openDifferences(page),
});

/** What can be done with a design now; the first one is its next step. */
export function nextSteps(book: DesignBook, page: DesignPage): NextStep[] {
  if (page.shelf !== "next" || page.problem !== null) return [];
  const approve = () => approveStep({ groups: [], pages: [page.id] }, { alone: tx("Approve This Design") });
  const number = numberOf(page);
  switch (page.standing) {
    case "offered":
      return [chooseStep(page), approve()];
    case "task":
    case "building":
      // Another copy's task can't be opened here, but this one may have a story of its own.
      if (isElsewhere(page)) return [approve()];
      return [
        ...(canTakeBack(page) ? [takeBackStep(page.title, [page])] : []),
        ...(number === null ? [] : [storyStep(number)]),
      ];
    case "built":
      if (!differencesOf(page)) return captureStep(book, page);
      return [compareStep(page), ...(number === null ? [] : [storyStep(number)])];
    default:
      return [approve()];
  }
}

/** The step on the row of a design; one without a drawing has none. */
export const rowStep = (book: DesignBook, page: DesignPage): NextStep | undefined =>
  (page.standing === "drawn" || page.standing === "chosen") && undrawn(book, page)
    ? undefined
    : nextSteps(book, page)[0];

/** Approve while anything can be approved, then what is to be chosen, taken back, opened or compared. */
export function featureSteps(book: DesignBook, { id, pages, group }: Feature): NextStep[] {
  const approve = () => approveStep({ groups: [id], pages: [] }, { look: "primary" });
  const [offered] = having(pages, "offered");
  const back = pages.filter(canTakeBack);
  const under = [...having(pages, "building"), ...having(pages, "task"), ...having(pages, "built")];
  const story = under.map(numberOf).find((n) => n !== null);
  const different = having(pages, "built").find((p) => differencesOf(p) > 0);
  const steps = [
    // The designs without a group are no feature: they are approved one by one.
    ...(group && pages.some((p) => !blockedBy(book, p)) ? [approve()] : []),
    ...(offered ? [chooseStep(offered)] : []),
    ...(back.length ? [takeBackStep(group?.title ?? tx("Other"), back)] : []),
    ...(story == null ? [] : [storyStep(story)]),
    ...(different ? [{ ...compareStep(different), alone: tx("Compare"), look: "word" as const }] : []),
  ];
  return steps.length || !group || !pages.length ? steps : [approve()];
}

/** For what is chosen together in the list. */
export const severalStep = (wanted: Wanted): NextStep => approveStep(wanted, { look: "primary" });

/** How the built screens come to Built, by the way the project has chosen. */
function captureStep(book: DesignBook, page: DesignPage): NextStep[] {
  switch (book.builtBy) {
    case "browser":
      return [{ label: tx("Capture"), icon: "image", run: () => void capture(screensOf(book, page)) }];
    case "command": {
      const command = captureOf(book, page);
      return command === null
        ? []
        : [{ label: tx("Copy the Capture Command"), icon: "copy", run: () => void copyText(command) }];
    }
    default:
      return [];
  }
}

export const openTask = (task: number) => void executeAction("factory.task.open", { task });

/** The screens a page is, or will be. */
export const screensOf = (book: DesignBook, page: DesignPage): string[] => [
  ...new Set(framesOn(book, page).map(screenOf)),
];

/** The project's command, for the screens this page will be. */
export const captureOf = (book: DesignBook, page?: DesignPage): string | null =>
  book.capture?.replace("{frames}", () => (page ? screensOf(book, page).join(",") : "")) ?? null;

/** What stands beside the words: how much is drawn, the letters, the option chosen, or what it waits for. */
export function besideStanding(book: DesignBook, page: DesignPage): string | null {
  const frames = framesOn(book, page);
  switch (page.standing) {
    case "drawn": {
      const states = frames.reduce((n, f) => n + f.states.length, 0);
      if (frames.length !== 1) return tx`${frames.length} frames, ${states} states`;
      return states === 1 ? tx("1 frame, 1 state") : tx`1 frame, ${states} states`;
    }
    case "offered":
      return page.choice && lettersOf(page.choice, (a, b) => tx`${a} or ${b}`);
    case "chosen":
      return page.choice?.options.find((o) => o.letter === page.choice!.chosen)?.title ?? null;
    case "task":
      return !isKept(page) && canTakeBack(page) ? tx("Waits to be picked up") : null;
    case "built": {
      const lacks = frames.filter((f) => {
        const built = book.frames.find((b) => b.id === screenOf(f));
        return !built || f.states.some((s) => !built.states.some((b) => b.id === s.id));
      });
      return lacks.length ? tx`Not captured yet: ${lacks.map((f) => f.title).join(", ")}` : null;
    }
    default:
      return null;
  }
}
