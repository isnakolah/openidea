/** What stands on the large canvas beside the designs, and the canvases that are on screen now. */
import { create } from "zustand";
import type { ComponentType } from "react";
import { onOtherProject } from "../store";
import type {
  BesideFrame,
  CanvasFollow,
  CanvasPlace,
  CanvasTop,
  ExactView,
  FlyOptions,
  FrameMark,
  InPlaceOfFrame,
} from "./canvasApi";
import { shareLive, type WantsLive } from "./canvasRules";
import type { Direction, PlacedFrame } from "./place";

export interface CanvasControls {
  focus(): void;
  zoomIn(): void;
  zoomOut(): void;
  actualSize(): void;
  /** The sheet as wide as the view. */
  fit(): void;
  fitSelection(): void;
  /** The next frame in a direction is chosen, and comes into view. */
  step(direction: Direction): void;
  /** A view on, or back. */
  page(by: 1 | -1): void;
  end(which: "top" | "bottom"): void;
  /** Opens the chosen frame; an opened one is given the pointer. */
  open(): void;
  comment(): void;
}

interface CanvasHandle {
  id: string;
  controls: CanvasControls;
  fly(place: CanvasPlace, options?: Omit<FlyOptions, "canvas">): boolean;
  where(): CanvasPlace | null;
}

const canvases = new Map<string, CanvasHandle>();
let focused: string | null = null;

export function registerCanvas(handle: CanvasHandle): () => void {
  canvases.set(handle.id, handle);
  return () => {
    if (canvases.get(handle.id) === handle) canvases.delete(handle.id);
  };
}
export const canvasOf = (id: string): CanvasHandle | undefined => canvases.get(id);

export const focusOn = (id: string | null) => void (focused = id);
/** The canvas with the keyboard. */
export const focusedCanvas = (): CanvasHandle | undefined => (focused === null ? undefined : canvases.get(focused));

/** The keyboard is on a sheet or on a frame, not in something that lies over them. */
export const isOnSheet = () => {
  const on = document.activeElement;
  return !!on?.closest("[data-design-canvas]") && !on.closest("[data-canvas-ui], input, textarea");
};

type Marks = ReadonlyMap<string, FrameMark>;

export interface CanvasUi {
  top: CanvasTop | null;
  faded: ReadonlySet<string> | null;
  steps: ComponentType<{ frames: readonly PlacedFrame[] }> | null;
  beside: BesideFrame | null;
  inPlace: InPlaceOfFrame | null;
  marks: ReadonlyMap<string, Marks>;
  follow: CanvasFollow | null;
  /** The frame that fills the view, and where to go back to. */
  opened: { key: string; back: ExactView | null; chosen: readonly string[] } | null;
  /** The frame that has the pointer and the keyboard. */
  tried: string | null;
}

const FRESH: CanvasUi = {
  top: null,
  faded: null,
  steps: null,
  beside: null,
  inPlace: null,
  marks: new Map(),
  follow: null,
  opened: null,
  tried: null,
};

export const useCanvas = create<CanvasUi>(() => FRESH);
onOtherProject(() => useCanvas.setState((s) => ({ ...FRESH, steps: s.steps, follow: s.follow })));

/** The person goes their own way: the canvas goes along with no agent until that was off once. */
let isLeft = false;
export const goesAlong = () => !isLeft && useCanvas.getState().follow?.goAlong === true;
export function leaveFollow() {
  if (!goesAlong()) return;
  isLeft = true;
  useCanvas.getState().follow?.onLeft();
}
export function setFollow(follow: CanvasFollow | null) {
  if (!follow?.goAlong) isLeft = false;
  useCanvas.setState({ follow });
}

// ---------------------------------------------------------------------------
// The live drawings, shared by all canvases

const wants = new Map<string, readonly WantsLive[]>();
export const useLive = create<{ live: ReadonlyMap<string, ReadonlySet<string>> }>(() => ({ live: new Map() }));

const same = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string>) =>
  a !== undefined && a.size === b.size && [...b].every((key) => a.has(key));

/** What a canvas would like to draw live, each time it has come to rest; `null` when it goes. */
export function wantLive(canvas: string, wanted: readonly WantsLive[] | null) {
  if (wanted) wants.set(canvas, wanted);
  else wants.delete(canvas);
  const { live } = useLive.getState();
  const next = shareLive(wants);
  // A canvas whose drawings stay is not drawn again.
  for (const [id, keys] of next) if (same(live.get(id), keys)) next.set(id, live.get(id)!);
  useLive.setState({ live: next });
}

// ---------------------------------------------------------------------------
// What was looked at

const listeners = new Set<(frame: PlacedFrame) => void>();
export const tellLookedAt = (frame: PlacedFrame) => listeners.forEach((tell) => tell(frame));
export function addLookedAt(listener: (frame: PlacedFrame) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
