/** The toolbar over the chosen frame: what can be done with it now, as icons. */
import { useRef, useState } from "react";
import { executeAction, registerActions } from "@/platform/actions";
import { shortcutLabel } from "@/platform/keymap";
import { tx, useTx } from "@/platform/i18n";
import type { DesignBook, FactorySnapshot } from "@/platform/ipc";
import { IconButton, Menu, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { changesOf, looksRight, showChanges, startBeside, writeBack } from "./besideFrame";
import {
  chosenNow,
  fillFrameSteps,
  frameMenu,
  LARGE_CANVAS,
  openLargeCanvas,
  placementNow,
  tryFrame,
} from "./canvasApi";
import { canvasOf, isOnSheet, useCanvas } from "./canvasStore";
import { openEarlier, startEarlier, stepEarlier, stepped, useEarlier } from "./earlier";
import { atSpot } from "./model";
import type { PlacedFrame } from "./place";
import { nextSteps, pressStep, severalStep, stepTip, type NextStep } from "./standing";
import { choose, useDesign } from "./state";
import { builtFacts } from "./asBuilt";
import styles from "./Canvas.module.css";

type Known = Pick<FactorySnapshot, "cards" | "setAside"> | null | undefined;

/** The steps of one frame, between Comment and More. */
export function stepsOfFrame(book: DesignBook, placed: PlacedFrame, factory: Known): NextStep[] {
  const page = book.pages.find((p) => p.id === placed.spot.split("/")[0]);
  if (placed.role === "entry" || !page || page.problem !== null) return [];

  if (placed.role === "built")
    return [
      {
        label: tx("Copy to Coming Next"),
        icon: "copy",
        run: () => void executeAction("factory.design.copyToNext", { frame: placed.frame }),
      },
      ...(changesOf(placed) === null
        ? []
        : [{ label: tx("What Changed"), icon: "diff", run: () => showChanges(placed.key) } satisfies NextStep]),
    ];

  if (placed.role === "asBuilt") {
    const facts = builtFacts(book, placed, factory);
    return [
      ...(facts?.toJudge
        ? [{ label: tx("Looks Right"), icon: "check", run: () => void looksRight(placed.key) } satisfies NextStep]
        : []),
      ...(facts?.canSendBack
        ? [{ label: tx("Send Back With a Note"), icon: "undo", run: () => writeBack(placed.key) } satisfies NextStep]
        : []),
    ];
  }

  const isOpen = page.standing === "offered";
  // Once it is approved, the choice is made.
  const canChoose = isOpen || (page.standing === "chosen" && placed.chosen === false);
  if (placed.role === "option" && placed.option !== null && canChoose) {
    const letter = placed.option;
    return [
      {
        label: isOpen ? tx`Choose ${letter}` : tx`Choose ${letter} Instead`,
        icon: "scale",
        tip: page.choice?.options.find((o) => o.letter === letter)?.tradeoff,
        run: () => void choose(page.id, letter),
      },
    ];
  }
  // What was drawn before the options waits for the same choice.
  return isOpen ? [] : nextSteps(book, page);
}

/** Several can only be approved, each design once. */
export function stepsOfSeveral(frames: readonly PlacedFrame[]): NextStep[] {
  const pages = [...new Set(frames.flatMap((f) => (f.shelf === "next" ? [f.spot.split("/")[0]!] : [])))];
  return pages.length ? [severalStep({ groups: [], pages })] : [];
}

/** It has a drawing that can take the pointer. */
const canTry = (book: DesignBook, placed: PlacedFrame) =>
  placed.role !== "asBuilt" && placed.role !== "entry" && !!atSpot(book, placed.spot)?.state?.digest;

function StepButton({ step }: { step: NextStep }) {
  const label = step.alone ?? step.label;
  return (
    <IconButton
      size="small"
      icon={step.icon}
      aria-label={label}
      aria-disabled={step.why !== undefined || undefined}
      aria-description={step.why ?? step.tip}
      onClick={(e) => pressStep(step, e.currentTarget)}
      {...tooltipAttrs(stepTip({ ...step, label }), step.action && shortcutLabel(step.action), true)}
    />
  );
}

function FrameSteps({ frames }: { frames: readonly PlacedFrame[] }) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  // The steps say why they are off while designs are approved.
  useDesign((s) => s.approving);
  const factory = useFactory((s) => s.factory);
  const more = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const placed = frames.at(-1);
  if (!book || !placed) return null;
  if (frames.length > 1) return stepsOfSeveral(frames).map((step) => <StepButton key={step.icon} step={step} />);
  const { key } = placed;
  return (
    <>
      {canTry(book, placed) && <IconButton size="small" icon="run" title="Try It" onClick={() => tryFrame(key)} />}
      <IconButton
        size="small"
        icon="comment-add"
        title="Comment"
        shortcut={shortcutLabel("factory.design.comment")}
        onClick={() => canvasOf(LARGE_CANVAS)?.controls.comment()}
      />
      {stepsOfFrame(book, placed, factory).map((step) => (
        <StepButton key={step.icon} step={step} />
      ))}
      <i className={styles.divider} aria-hidden="true" />
      <IconButton
        ref={more}
        size="small"
        icon="more"
        title="More"
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      />
      <Menu
        open={menu}
        onClose={() => setMenu(false)}
        anchor={more}
        placement="bottom-end"
        aria-label={tx("More")}
        items={menu ? frameMenu(key) : []}
      />
    </>
  );
}

/** A frame a menu, a comment or a link names; without one the chosen frame. */
interface FrameArg {
  /** Its key in the placement, or its spot. */
  key?: string;
  /** `page/frame`, when no key is known. */
  frame?: string | null;
  /** Of an earlier drawing: the one that was there then. */
  atMs?: number | null;
}

function frameOf(arg: unknown): PlacedFrame | undefined {
  const { key, frame } = (arg ?? {}) as FrameArg;
  const placement = placementNow();
  const named = key ?? frame;
  if (named == null) return chosenNow().at(-1);
  return (
    placement?.frameByKey.get(named) ??
    placement?.frames.find((f) => f.role !== "asBuilt" && (f.spot === named || f.frame === named))
  );
}

/** The canvas is on screen, with the frame chosen. */
async function goToFrame({ key }: PlacedFrame) {
  const isThere = canvasOf(LARGE_CANVAS) !== undefined && useDesign.getState().view === "canvas";
  if (!isThere) return openLargeCanvas({ at: "spot", spot: key }, { choose: true, focus: true });
  if (!useDesign.getState().selection.includes(key)) useDesign.setState({ selection: [key] });
}

const canStep = (by: 1 | -1) => {
  const { shown } = useEarlier.getState();
  return isOnSheet() && shown !== null && useCanvas.getState().inPlace !== null && stepped(shown, by) !== shown.at;
};

const stepAction = (id: string, title: string, by: 1 | -1) => ({
  id: `factory.design.${id}`,
  title,
  category: "Software Factory",
  when: "factoryDesignInPlace",
  keyWhen: "factoryDesignCanvas && factoryDesignInPlace",
  enabled: () => canStep(by),
  run: () => stepEarlier(by),
});

export function startFrameSteps(): () => void {
  const offs = [
    fillFrameSteps(FrameSteps),
    startEarlier(),
    startBeside(),
    registerActions([
      {
        id: "factory.design.changes",
        title: "What Changed",
        category: "Software Factory",
        icon: "diff",
        when: "projectOpen",
        enabled: ({ arg }) => {
          const placed = frameOf(arg);
          return placed !== undefined && changesOf(placed) !== null;
        },
        run: async ({ arg }) => {
          const placed = frameOf(arg)!;
          await goToFrame(placed);
          showChanges(placed.key);
        },
      },
      {
        id: "factory.design.earlier",
        title: "Earlier Drawings",
        category: "Software Factory",
        icon: "history",
        when: "projectOpen",
        enabled: ({ arg }) => {
          const placed = frameOf(arg);
          return placed !== undefined && placed.role !== "asBuilt";
        },
        run: async ({ arg }) => {
          const placed = frameOf(arg)!;
          await goToFrame(placed);
          await openEarlier(placed.key, (arg as FrameArg | undefined)?.atMs);
        },
      },
      stepAction("earlierDrawing", "Design: Earlier Drawing", 1),
      stepAction("laterDrawing", "Design: Later Drawing", -1),
    ]),
  ];
  return () => offs.forEach((off) => off());
}
