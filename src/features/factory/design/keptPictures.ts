/**
 * Kept pictures: a small image of a drawing, for where a live one is too much. They are made in the
 * background from what the canvas wants, one at a time while nothing moves, and are kept in the app's
 * cache. Where none can be made (a remote or browser session, a platform that can't) there is never one.
 */
import type { DesignDrawingOf } from "@/platform/ipc";
import type { Size } from "./viewport";

/** How wide a kept picture is, in pixels; its height follows the drawing's. */
export const KEPT_PICTURE_WIDTH = 320;

/** A drawing to have a picture of: what `useDrawing` asks for, and the size it is drawn at. */
export interface WantedPicture {
  of: DesignDrawingOf;
  /** The drawing's digest in the book (`DesignFrameState.digest`). One without a drawing is not wanted. */
  digest: string;
  /** The drawing's own size at 100 % (`sizeOf`), not the size on the screen. */
  size: Size;
}

/**
 * The picture of a drawing in the theme shown now, as the `src` of an `<img>`; `undefined` until there is
 * one, and always for a digest of `null`. The component draws again when it arrives. This only looks:
 * a picture is made when it is wanted.
 */
export function useKeptPicture(_digest: string | null, _size: Size): string | undefined {
  return undefined;
}

/**
 * The drawings `canvas` would like pictures of, nearest first; it replaces what that canvas wanted before.
 * To be called each time its view settles, and with an empty list when it goes. Those that have a picture
 * may be in it.
 */
export function wantKeptPictures(_wanted: readonly WantedPicture[], _canvas = "canvas"): void {}

/**
 * Whether `canvas` pans, zooms or flies: no picture is begun while any canvas does. One that goes while
 * it moves has to say `false`.
 */
export function keptPicturesMoving(_moving: boolean, _canvas = "canvas"): void {}
