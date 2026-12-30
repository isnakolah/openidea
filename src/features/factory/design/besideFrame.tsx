/** The card beside the chosen frame: what was built differently, or what a proposal changes. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import { lazyComponent } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { taskName } from "../shared/names";
import { useFactory } from "../store";
import { chosenNow, placementNow, showBeside, type BesideFrame } from "./canvasApi";
import { useCanvas } from "./canvasStore";
import { focusCanvas } from "./earlier";
import { atSpot } from "./model";
import type { PlacedFrame } from "./place";
import { differencesText } from "./standing";
import { change, useDesign } from "./state";
import { builtFacts } from "./asBuilt";

const BuiltCard = lazyComponent(() => import("./BuiltCard").then((m) => m.BuiltCard));
const Changes = lazyComponent(() => import("./BuiltCard").then((m) => m.Changes));

interface CardUi {
  /** "What Changed" is open, and goes along with the frame that is chosen. */
  changes: boolean;
  /** The frame of "As built" that a note is written on. */
  writing: string | null;
  /** The frame whose card was closed; it comes back when the frame is chosen again. */
  closed: string | null;
}

const useCard = create<CardUi>(() => ({ changes: false, writing: null, closed: null }));
export const useWriting = (key: string) => useCard((s) => s.writing === key);

/** The state whose differences "What Changed" lists: the drawing itself, or of a built screen its proposal. */
export function changesOf(placed: PlacedFrame): string | null {
  const { book } = useDesign.getState();
  const placement = placementNow();
  if (!book || !placement || placed.role === "asBuilt" || placed.role === "entry") return null;
  const fromOf = ({ spot }: PlacedFrame) => atSpot(book, spot)?.state?.from ?? null;
  if (placed.role !== "built") return fromOf(placed) === null ? null : placed.spot;
  const next = placement.frames.find((f) => f.shelf === "next" && f.role !== "asBuilt" && fromOf(f) === placed.spot);
  return next?.spot ?? null;
}

/** The card that is ours, and what it is about. */
let mine: { card: BesideFrame; about: string } | null = null;

function wanted(): { about: string; frame: string; label: string; content: BesideFrame["content"] } | null {
  const { book, view } = useDesign.getState();
  const { changes, writing, closed } = useCard.getState();
  const chosen = chosenNow();
  const only = chosen.length === 1 ? chosen[0]! : null;
  if (!book || !only || view !== "canvas") return null;
  const facts = builtFacts(book, only, useFactory.getState().factory);
  if (facts) {
    const isWriting = writing === only.key;
    if (!isWriting && (facts.count === 0 || closed === only.key)) return null;
    const label = facts.count ? differencesText(facts.count) : tx("Send Back With a Note");
    return { about: `built:${only.key}:${label}`, frame: only.key, label, content: <BuiltCard frame={only.key} /> };
  }
  const spot = changes ? changesOf(only) : null;
  if (spot === null) return null;
  return {
    about: `changes:${only.key}:${spot}`,
    frame: only.key,
    label: tx("What Changed"),
    content: <Changes spot={spot} />,
  };
}

/** Puts up what the chosen frame has to say, or takes our card away; another's card is left alone. */
function sync() {
  const next = wanted();
  if (!next) {
    if (mine && useCanvas.getState().beside === mine.card) showBeside(null);
    mine = null;
    return;
  }
  if (mine?.about === next.about) return;
  const { about, ...rest } = next;
  const card: BesideFrame = {
    ...rest,
    onClose: () => {
      // One of ours that follows it says nothing of the person's.
      if (mine?.card !== card) return;
      mine = null;
      useCard.setState({ changes: false, writing: null, closed: card.frame });
    },
  };
  mine = { card, about };
  showBeside(card);
}

/** "What Changed" of a frame, which is chosen for it. */
export function showChanges(key: string) {
  if (!useDesign.getState().selection.includes(key) || chosenNow().length !== 1)
    useDesign.setState({ selection: [key] });
  useCard.setState({ changes: true });
  focusCanvas();
}

export const writeBack = (key: string) => useCard.setState({ writing: key });

export function endWriting() {
  useCard.setState({ writing: null });
  focusCanvas();
}

const factsNow = (key: string) => {
  const { book } = useDesign.getState();
  const placed = placementNow()?.frameByKey.get(key);
  return book && placed ? builtFacts(book, placed, useFactory.getState().factory) : null;
};

/** The person says that what was built is right as it is. */
export async function looksRight(key: string) {
  const facts = factsNow(key);
  if (!facts?.toJudge) return;
  const done = await change({
    type: "designAccept",
    page: facts.page.id,
    candidate: facts.compared!.candidate,
  });
  // The button that was pressed is gone.
  if (done) focusCanvas();
}

/** Gives it back to the Builder with a note, as a pin on what was built. */
export async function sendBack(key: string, text: string): Promise<boolean> {
  const { book } = useDesign.getState();
  const placed = placementNow()?.frameByKey.get(key);
  const facts = factsNow(key);
  if (!book || !placed || !facts?.card || !facts.canSendBack) return false;
  const { page, card } = facts;
  const { frame, state } = atSpot(book, placed.spot) ?? {};
  const isCaptured = placed.built?.type === "document";
  const pin = {
    surface: isCaptured && frame && state ? `${page.title}, ${frame.title}, ${state.title}` : page.title,
    x: 0.5,
    y: 0.5,
    target: null,
    version: null,
    momentMs: null,
    still: isCaptured ? null : (placed.built?.digest ?? null),
    state: "open" as const,
  };
  const done = await change({ type: "sendPins", task: card.id, pins: [{ text, pin }] });
  if (!done) return false;
  endWriting();
  notifications().notify({
    level: "info",
    key: "factory.design.step",
    title: tx("Sent back with your note."),
    body: tx`The Builder works on ${taskName(card.id)} again.`,
    verbatim: true,
    userInitiated: true,
    system: false,
  });
  return true;
}

export function startBeside(): () => void {
  const offs = [
    useDesign.subscribe((s, before) => {
      if (s.selection !== before.selection) {
        const { writing, closed } = useCard.getState();
        if (writing !== null || closed !== null) return useCard.setState({ writing: null, closed: null });
      }
      if (s.selection !== before.selection || s.book !== before.book || s.view !== before.view) sync();
    }),
    useFactory.subscribe((s, before) => {
      if (s.factory !== before.factory) sync();
    }),
    useCard.subscribe(sync),
  ];
  return () => {
    offs.forEach((off) => off());
    if (mine && useCanvas.getState().beside === mine.card) showBeside(null);
    mine = null;
    useCard.setState({ changes: false, writing: null, closed: null });
  };
}
