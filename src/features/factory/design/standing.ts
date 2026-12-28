/** Where a page of Coming Next stands, in words, and what comes next for it. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { DesignBook, DesignPage, DesignStanding } from "@/platform/ipc";
import { copyText, type IconName, type StatusKind } from "@/ui";
import { withNames } from "../shared/names";
import type { Tone } from "../shared/ui";
import { framesOn, isToChoose, lettersOf, screenOf } from "./model";
import { capture, onlyToRead, openPage, sayWhyOff, useDesign } from "./state";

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

function words({ standing, choice, task }: DesignPage): string {
  const number = task?.number ?? null;
  switch (standing) {
    case "offered":
      return tx("Waits for your choice");
    case "chosen":
      return tx`${choice?.chosen ?? ""} is chosen`;
    case "task":
      return number === null ? tx("A task of another copy") : tx`Approved: #${number}`;
    case "building":
      return tx`Being built by #${number ?? ""}`;
    case "built":
      return tx`Built by #${number ?? ""}. Waits for the capture`;
    default:
      return tx("Drawn");
  }
}

/** On Built nothing is said: everything there is as the product is. */
export const standingOf = (page: DesignPage): Standing => ({
  text: page.standing === null ? "" : withNames(words(page)),
  ...LOOKS[page.standing ?? "drawn"],
});

/** What a button of a step says beside its name: why it can't be done, else what it does. */
export const stepTip = ({ label, tip, why }: NextStep): string => [label, why ?? tip].filter(Boolean).join("\n");

export interface NextStep {
  label: string;
  icon: IconName;
  /** What it does, in one line. */
  tip?: string;
  /** Why it can't be done yet. */
  why?: string;
  /** It makes the design a task. */
  approves?: true;
  /**
   * `from`: the button that was pressed; what opens is placed at it and gives the keyboard back to it.
   * `toList`: without a button, the list takes the keyboard afterwards.
   */
  run: (from: HTMLElement | null, toList?: boolean) => void;
}

/** A step that is off says why. */
export const pressStep = ({ why, run }: NextStep, from: HTMLElement) =>
  why === undefined ? run(from) : sayWhyOff(why);

/** What approving does. */
export const approveTip = () => tx("The design becomes a task on the Work board, and the factory builds it.");

const approve = (book: DesignBook, page: DesignPage): NextStep => ({
  label: tx("Approve"),
  icon: "check",
  tip: approveTip(),
  why: whyNot(book, page),
  approves: true,
  run: (anchor, toList = false) => {
    // From a menu there is no button left to stand at: the page's own head has one.
    if (!anchor) openPage(page.id);
    useDesign.setState({ making: { page: page.id, anchor, toList } });
  },
});

/** Rule 3 of the plan, as the factory says it too. */
export const chooseFirst = () => tx("Choose an option first. A design with an open choice can't be built.");
/** One batch at a time, so that the tasks keep the order of the list. */
export const approvingNow = () => tx("Designs are being approved. Wait until that is done.");
export const anotherCopy = () => tx("Another copy of this project has a task for this design.");

/** A task of this factory builds the page, or has built it. */
export const isApproved = ({ standing, task }: DesignPage): boolean =>
  standing === "built" || ((standing === "task" || standing === "building") && (task?.number ?? null) !== null);

/** The first frame without a drawing. */
export const undrawn = (book: DesignBook, page: DesignPage) =>
  framesOn(book, page).find((f) => !f.states.length || f.states.some((s) => s.digest === null));

/** Why a page can't be approved now, in the factory's words and order (`design/task.rs`). */
export function whyNot(book: DesignBook, page: DesignPage): string | undefined {
  const reading = onlyToRead();
  if (reading !== undefined) return reading;
  if (page.problem !== null) return tx("This page can't be read. Nothing on it was changed.");
  if (isToChoose(page)) return chooseFirst();
  const missing = framesOn(book, page).length ? undrawn(book, page) : page;
  if (missing) return tx`${missing.title} has no drawing yet.`;
  if (!isApproved(page)) return useDesign.getState().approving ? approvingNow() : undefined;
  return page.standing === "built"
    ? standingOf(page).text
    : withNames(tx`#${page.task?.number ?? ""} builds this design already.`);
}

/** What can be done with a page now; the first one is its next step. */
export function nextSteps(book: DesignBook, page: DesignPage): NextStep[] {
  if (page.shelf !== "next" || page.problem !== null) return [];
  switch (page.standing) {
    case "offered":
      return [{ label: tx("Choose"), icon: "scale", run: () => openPage(page.id) }, approve(book, page)];
    case "task":
    case "building": {
      const number = page.task?.number ?? null;
      // Another copy's task can't be opened here, but this one may have a task of its own.
      if (number === null) return [approve(book, page)];
      return [
        { label: tx("Open the Task"), icon: "open-in-tool-window", run: () => openTask(number) },
        approve(book, page),
      ];
    }
    case "built":
      return captureStep(book, page);
    default:
      return [approve(book, page)];
  }
}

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

/** What stands beside the words: how much is drawn, the letters, the option chosen, or what the capture lacks. */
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
