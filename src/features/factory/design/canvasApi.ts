/**
 * What the rest of the product uses of the design canvas. There is one large canvas, in the Design tool, and any
 * number of small windows onto the same sheet. A frame, a design and a band are named by their keys in `place.ts`.
 * The canvas itself is loaded when it is first shown, so this file may be imported from anywhere in the factory.
 */
import type { ComponentType, ReactNode } from "react";
import type { IconName, MenuItem } from "@/ui";
import type { PlacedFrame, Placement } from "./place";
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
  return null;
}

/** As `usePlacement`, for an action or a listener. */
export function placementNow(): Placement | null {
  return null;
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
export function flyTo(_place: CanvasPlace, _options?: FlyOptions): boolean {
  return false;
}

/** Opens the Design tool on its canvas, from anywhere, reads the book if need be, and flies there. */
export function openLargeCanvas(_place: CanvasPlace, _options?: Omit<FlyOptions, "canvas">): Promise<void> {
  return Promise.resolve();
}

/** Where a canvas stands now, to come back to with `flyTo` or `openLargeCanvas`; `null` when it is not on screen. */
export function whereIs(_canvas?: string): CanvasPlace | null {
  return null;
}

/** The steps that `factory.design.decide` can name; links in old messages have them. */
export type DesignStep = "brief" | "options" | "chosen" | "built";

/** What `factory.design.decide` does: the brief is the story, every other step is a place on the large canvas. */
export function openStep(_page: string, _step?: DesignStep): Promise<void> {
  return Promise.resolve();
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
}

/**
 * The canvas in a window of its own. It reads the book, leaves the wheel to the page until it is pressed, and says
 * so itself when what it starts at is not in the book any more.
 */
export function DesignWindow(_props: DesignWindowProps): ReactNode {
  return null;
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
  return null;
}

/** Lets designs of the large canvas stand back, by key, and nothing move; `null` ends it. */
export function fadeDesigns(_designs: ReadonlySet<string> | null): void {}

/** A search begins: keeps where the person is. Calling it again during the search changes nothing. */
export function beginSearch(): void {}

/** The search ends. `back`: flies to where the person was before it. The canvas gets the keyboard either way. */
export function endSearch(_back: boolean): void {}

// ---------------------------------------------------------------------------
// 4. The chosen frames of the large canvas, and what stands around a frame

/** The frames that are chosen, in the order they were; the toolbar stands over the last one. */
export function useChosen(): readonly PlacedFrame[] {
  return NONE;
}

/** As `useChosen`, for an action. */
export function chosenNow(): readonly PlacedFrame[] {
  return NONE;
}

/** Chooses frames by key, without moving; an empty list chooses none. */
export function chooseFrames(_keys: readonly string[]): void {}

/** Gives a frame the pointer and the keyboard, as Enter on an opened one does; Escape gives them back. */
export function tryFrame(_key: string): void {}

/** The menu of a frame, the same as its right click opens. */
export function frameMenu(_key: string): MenuItem[] {
  return [];
}

/** Drawn inside a `Toolbar` that the canvas places over the last of the chosen frames. */
export type FrameStepsComponent = ComponentType<{ frames: readonly PlacedFrame[] }>;

/** Fills the toolbar over the chosen frame; the function it returns empties it. */
export function fillFrameSteps(_steps: FrameStepsComponent): () => void {
  return () => {};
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
export function showBeside(_card: BesideFrame | null): void {}

export interface InPlaceOfFrame {
  /** The key of the frame. */
  frame: string;
  /** At the frame's own size at 100 %. */
  content: ReactNode;
  /** In the frame's toolbar instead of its steps. */
  steps: ReactNode;
  /** It was closed with Escape, or another one took its place. Not called for `showInPlace(null)`. */
  onClose?: () => void;
}

/** Shows something else in a frame's own place: an earlier drawing. `null` gives the frame back. */
export function showInPlace(_other: InPlaceOfFrame | null): void {}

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
export function markFrames(_source: string, _marks: ReadonlyMap<string, FrameMark>): void {}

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
export function followOnCanvas(_follow: CanvasFollow | null): void {}

/** Told once for each time a frame was looked at: 200 px wide in view for 2 s, or opened. On any canvas. */
export function onLookedAt(_listener: (frame: PlacedFrame) => void): () => void {
  return () => {};
}

const NONE: readonly PlacedFrame[] = [];
