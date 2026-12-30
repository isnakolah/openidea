/**
 * What the rest of the product uses of the design canvas. There is one large canvas, in the Design tool, and any
 * number of small windows onto the same sheet. A frame, a design and a band are named by their keys in `place.ts`.
 * The canvas itself is loaded when it is first shown, so this file may be imported from anywhere in the factory.
 */
import { createElement, useMemo, type ComponentType, type ReactNode } from "react";
import { lazyComponent, type IconName, type MenuItem } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { addLookedAt, canvasOf, setFollow, useCanvas } from "./canvasStore";
import { menuOfFrame } from "./frameMenu";
import { DESIGN_KIND } from "./kind";
import type { PlacedFrame, Placement } from "./place";
import { placementOf } from "./placement";
import { goTo, loadBook, useDesign, wantBook } from "./state";
import type { Point } from "./viewport";

// ---------------------------------------------------------------------------
// Places

/** Exactly what is looked at, whatever the size of the window: what its middle is on, and the zoom. */
export interface ExactView {
  /** The key of the frame nearest to the middle. */
  frame: string;
  /** From that frame's top left corner to the middle, at 100 %. */
  offset: Point;
  zoom: number;
}

/** Somewhere on the sheet. It is looked up when it is gone to, so it may be named before the book is read. */
export type CanvasPlace =
  | { at: "top" }
  /** The first band of what is built. */
  | { at: "built" }
  /** `coming:<group>`, `built:<group>`, `components` or `assets`. */
  | { at: "band"; band: string }
  /** A page's id, or `entry:<id>`. */
  | { at: "design"; design: string }
  /** `page/frame/state`, `page/frame` or `page`. */
  | { at: "spot"; spot: string }
  | { at: "view"; view: ExactView };

/** The id of the large canvas; every function that takes a canvas means this one when none is named. */
export const LARGE_CANVAS = "design";

/** Where everything stands, of the book as it is now; `null` until it is read. Look things up in it with `place.ts`. */
export function usePlacement(): Placement | null {
  return useDesign((s) => (s.book ? placementOf(s.book) : null));
}

/** As `usePlacement`, for an action or a listener. */
export function placementNow(): Placement | null {
  const { book } = useDesign.getState();
  return book ? placementOf(book) : null;
}

// ---------------------------------------------------------------------------
// Going somewhere

export interface FlyOptions {
  /** The id of a small window; the large canvas without it. */
  canvas?: string;
  /** Also chooses the frame of a spot, or the first one of a design. A band chooses nothing. */
  choose?: boolean;
  /** Also gives the canvas the keyboard, on the frame it chose. */
  focus?: boolean;
}

/** Flies a canvas that is on screen to a place. `false`, and nothing happens, when it is not there or the place is gone. */
export function flyTo(place: CanvasPlace, { canvas = LARGE_CANVAS, ...options }: FlyOptions = {}): boolean {
  return canvasOf(canvas)?.fly(place, options) ?? false;
}

/** Opens the Design tool on its canvas, from anywhere, reads the book if need be, and flies there. */
export async function openLargeCanvas(place: CanvasPlace, options?: Omit<FlyOptions, "canvas">): Promise<void> {
  await editorService().openInput({ kind: DESIGN_KIND, key: DESIGN_KIND }, { focus: true });
  wantBook();
  if (!useDesign.getState().book) await loadBook();
  goTo(place, options);
}

/** Where a canvas stands now, to come back to with `flyTo` or `openLargeCanvas`; `null` when it is not on screen. */
export function whereIs(canvas: string = LARGE_CANVAS): CanvasPlace | null {
  return canvasOf(canvas)?.where() ?? null;
}

/** The steps that `factory.design.decide` can name; links in old messages have them. */
export type DesignStep = "brief" | "options" | "chosen" | "built";

/** What `factory.design.decide` does: the brief is the story, every other step is a place on the large canvas. */
export async function openStep(page: string, step?: DesignStep): Promise<void> {
  if (!useDesign.getState().book) await loadBook();
  const { book } = useDesign.getState();
  const placement = placementNow();
  const frames = (placement?.designByKey.get(page)?.frames ?? []).map((key) => placement!.frameByKey.get(key)!);
  const at =
    step === "options"
      ? frames.find((f) => f.role === "option")
      : step === "chosen"
        ? frames.find((f) => f.chosen === true)
        : step === "built"
          ? frames.find((f) => f.role === "asBuilt")
          : undefined;
  // One that was built since has left its place to the screen it became.
  const became = placement?.designByKey.has(page) ? null : book?.left.find((l) => l.page === page)?.became[0];
  const place: CanvasPlace = became
    ? { at: "spot", spot: became }
    : at
      ? { at: "spot", spot: at.key }
      : { at: "design", design: page };
  await openLargeCanvas(place, { choose: true, focus: true });
  const group = step === "brief" ? book?.pages.find((p) => p.id === page)?.group : null;
  if (group == null) return;
  goTo({ at: "band", band: `coming:${group}` });
  useDesign.setState({ telling: group });
}

// ---------------------------------------------------------------------------
// 1. A small window, in a page, a message or a box

export interface DesignWindowProps {
  /** Its own on the whole screen, such as `story:12` or `message:<id>`; `flyTo` names it. */
  id: string;
  /** Read when it appears; to go elsewhere afterwards use `flyTo`. */
  start: CanvasPlace;
  /** 258 in a page and in the chat, 226 in the approve box. */
  height: number;
  /** What it shows, for a screen reader. */
  label: string;
  /** Designs that are outlined, by key. */
  marked?: readonly string[];
  /** Designs that stand back, by key. Nothing moves. */
  faded?: readonly string[];
  /** Kept pictures only, until the person presses in it: for a chat. */
  still?: boolean;
  /** At its corner, after "Open on the Canvas", which is always there: the one step its design waits for. */
  bar?: ReactNode;
  /** What stands behind a design's name, quieter than it, by the design's key. */
  notes?: ReadonlyMap<string, string>;
}

const Window = lazyComponent(() => import("./CanvasWindow").then((m) => m.CanvasWindow));

/**
 * The canvas in a window of its own. It reads the book, leaves the wheel to the page until it is pressed, and says
 * so itself when what it starts at is not in the book any more.
 */
export function DesignWindow(props: DesignWindowProps): ReactNode {
  return createElement(Window, props);
}

// ---------------------------------------------------------------------------
// 2. The list beside the large canvas

/** What stands at the top of the large canvas. */
export interface CanvasTop {
  /** The key of the band. */
  band: string;
  /** The key of the design; `null` over a band's title. */
  design: string | null;
}

/** The band and the design to mark and reveal in the list; `null` until the canvas is on screen. */
export function useCanvasTop(): CanvasTop | null {
  return useCanvas((s) => s.top);
}

/** Lets designs of the large canvas stand back, by key, and nothing move; `null` ends it. */
export function fadeDesigns(faded: ReadonlySet<string> | null): void {
  useCanvas.setState({ faded });
}

/** A search begins: keeps where the person is. Calling it again during the search changes nothing. */
export function beginSearch(): void {
  if (useDesign.getState().searchedFrom === null) useDesign.setState({ searchedFrom: whereIs() });
}

/** The search ends. `back`: flies to where the person was before it. The canvas gets the keyboard either way. */
export function endSearch(back: boolean): void {
  const from = useDesign.getState().searchedFrom;
  useDesign.setState({ searchedFrom: null });
  if (back && from) flyTo(from);
  canvasOf(LARGE_CANVAS)?.controls.focus();
}

// ---------------------------------------------------------------------------
// 4. The chosen frames of the large canvas, and what stands around a frame

/** The frames that are chosen, in the order they were; the toolbar stands over the last one. */
export function useChosen(): readonly PlacedFrame[] {
  const placement = usePlacement();
  const keys = useDesign((s) => s.selection);
  return useMemo(() => framesOf(placement, keys), [placement, keys]);
}

/** As `useChosen`, for an action. */
export function chosenNow(): readonly PlacedFrame[] {
  return framesOf(placementNow(), useDesign.getState().selection);
}

/** Chooses frames by key, without moving; an empty list chooses none. */
export function chooseFrames(keys: readonly string[]): void {
  useDesign.setState({ selection: keys });
}

/** Gives a frame the pointer and the keyboard, as Enter on an opened one does; Escape gives them back. */
export function tryFrame(key: string): void {
  useDesign.setState({ selection: [key] });
  useCanvas.setState({ tried: key });
}

/** The menu of a frame, the same as its right click opens. */
export function frameMenu(key: string): MenuItem[] {
  const { book } = useDesign.getState();
  const frame = placementNow()?.frameByKey.get(key);
  return book && frame ? menuOfFrame(book, frame) : [];
}

/** Drawn inside a `Toolbar` that the canvas places over the last of the chosen frames. */
export type FrameStepsComponent = ComponentType<{ frames: readonly PlacedFrame[] }>;

/** Fills the toolbar over the chosen frame; the function it returns empties it. */
export function fillFrameSteps(steps: FrameStepsComponent): () => void {
  useCanvas.setState({ steps });
  return () => useCanvas.setState((s) => (s.steps === steps ? { steps: null } : {}));
}

export interface BesideFrame {
  /** The key of the frame. */
  frame: string;
  /** What it stands at, as a share (0 to 1) of the frame; beside the whole frame without it. */
  at?: Point;
  /** The name of the card, for a screen reader. */
  label: string;
  content: ReactNode;
  /** It was closed with Escape, or another one took its place. Not called for `showBeside(null)`. */
  onClose?: () => void;
}

/** Shows one card beside a frame, inside the canvas: a thread, a list of differences. `null` takes it away. */
export function showBeside(card: BesideFrame | null): void {
  const before = useCanvas.getState().beside;
  useCanvas.setState({ beside: card });
  if (card && before && before !== card) before.onClose?.();
}

export interface InPlaceOfFrame {
  /** The key of the frame. */
  frame: string;
  /** At the frame's own size at 100 %; `null` leaves the frame as it is. */
  content: ReactNode;
  /** In the frame's toolbar instead of its steps. */
  steps: ReactNode;
  /** The name of the toolbar then, for a screen reader. */
  label?: string;
  /** Under the frame, instead of its caption. */
  under?: ReactNode;
  /** It was closed with Escape, or another one took its place. Not called for `showInPlace(null)`. */
  onClose?: () => void;
}

/** Shows something else in a frame's own place: an earlier drawing. `null` gives the frame back. */
export function showInPlace(other: InPlaceOfFrame | null): void {
  const before = useCanvas.getState().inPlace;
  useCanvas.setState({ inPlace: other });
  if (other && before && before !== other) before.onClose?.();
}

/** A small mark on a frame's corner. A frame under 36 px has none. */
export interface FrameMark {
  /** A dot, or an icon. */
  look: "dot" | IconName;
  /** Its tooltip, and what a screen reader says. */
  tip: string;
  /** Makes it a button. */
  run?: () => void;
}

/** The marks one source puts on frames of the large canvas, by key; it replaces what that source had before. */
export function markFrames(source: string, marks: ReadonlyMap<string, FrameMark>): void {
  useCanvas.setState((s) => ({ marks: new Map(s.marks).set(source, marks) }));
}

// ---------------------------------------------------------------------------
// 5. Agents, and what is new

export interface AgentOnCanvas {
  /** As the person calls them, beside the cursor. */
  name: string;
  /** The key of the frame they are on, which is outlined. */
  frame: string;
  /** As a share (0 to 1) of the frame; its middle without it. */
  at?: Point;
}

export interface CanvasFollow {
  agents: readonly AgentOnCanvas[];
  /** Goes along with the first agent, at most every 2 s. */
  goAlong: boolean;
  /** The person panned, zoomed or chose something: it goes along no more until `goAlong` was `false` once. */
  onLeft: () => void;
}

/** Shows agents on the large canvas and goes along with them; `null` while Follow is off. Call it at each change. */
export function followOnCanvas(follow: CanvasFollow | null): void {
  setFollow(follow);
}

/**
 * Told once for each time a frame was looked at: 200 px wide in view for 2 s, or opened; again when it is drawn
 * again meanwhile. On any canvas.
 */
export function onLookedAt(listener: (frame: PlacedFrame) => void): () => void {
  return addLookedAt(listener);
}

/** Those that are in the book, in the order they were chosen. */
const framesOf = (placement: Placement | null, keys: readonly string[]): readonly PlacedFrame[] =>
  placement
    ? keys.flatMap((key) => {
        const frame = placement.frameByKey.get(key);
        return frame ? [frame] : [];
      })
    : [];
