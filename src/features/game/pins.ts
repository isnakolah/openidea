/** Comments pinned on the picture: where they are, their numbers, and what is sent of them. */
import type { Message, Pin, PinDraft } from "@/platform/ipc";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A place on the picture, in parts of its width and height; an area hangs from its top left. */
export interface Place extends Point {
  width?: number;
  height?: number;
}

/** A pin that was not sent yet. */
export interface DraftPin {
  id: string;
  place: Place;
  /** What is under it, in words. */
  target: string | null;
  text: string;
  momentMs: number | null;
  version: number | null;
  surface: string;
  /** Digest of the picture it was placed on, once the host keeps it. */
  still: string | null;
}

/** Where a picture of `size` lies in `stage` when all of it shows, with nothing cut off. */
export function pictureBox(stage: { width: number; height: number }, size: { width: number; height: number }): Box {
  if (!(size.width > 0 && size.height > 0 && stage.width > 0 && stage.height > 0))
    return { x: 0, y: 0, width: Math.max(0, stage.width), height: Math.max(0, stage.height) };
  const scale = Math.min(stage.width / size.width, stage.height / size.height);
  const width = size.width * scale;
  const height = size.height * scale;
  return { x: (stage.width - width) / 2, y: (stage.height - height) / 2, width, height };
}

const part = (value: number) => Math.min(1, Math.max(0, value));

/** The part of the picture at a point of the stage; `null` beside the picture. */
export function toPicture(point: Point, box: Box): Point | null {
  const x = (point.x - box.x) / box.width;
  const y = (point.y - box.y) / box.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export const toStage = (place: Point, box: Box): Point => ({
  x: box.x + place.x * box.width,
  y: box.y + place.y * box.height,
});

/** Under this many pixels a drag is a shaky click. */
const DRAG = 6;

/** What was meant between press and release: a point, or an area cut to the picture. */
export function placeOf(from: Point, to: Point, box: Box): Place | null {
  const start = toPicture(from, box);
  if (!start) return null;
  if (Math.abs(to.x - from.x) < DRAG && Math.abs(to.y - from.y) < DRAG) return start;
  const end = { x: part((to.x - box.x) / box.width), y: part((to.y - box.y) / box.height) };
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export const middleOf = (place: Place): Point => ({
  x: place.x + (place.width ?? 0) / 2,
  y: place.y + (place.height ?? 0) / 2,
});

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** The pins as the factory takes them: an area is said in words, since a pin there is a point. */
export function toRequest(drafts: readonly DraftPin[]): PinDraft[] {
  return drafts.map(({ place, target, text, momentMs, version, surface, still }) => {
    const { width, height } = place;
    const area =
      width && height
        ? `area ${percent(width)} by ${percent(height)} of the picture from ${percent(place.x)}, ${percent(place.y)}`
        : null;
    return {
      text: text.trim(),
      pin: {
        surface,
        ...middleOf(place),
        target: area ? (target ? `${target}, ${area}` : area) : target,
        version,
        momentMs,
        still,
        state: "open",
      },
    };
  });
}

export type PinnedMessage = Message & { pin: Pin };

export const pinned = (messages: readonly Message[]): PinnedMessage[] =>
  messages.filter((m): m is PinnedMessage => m.pin !== null);

export const isOpen = (m: PinnedMessage) => m.pin.state !== "resolved";
