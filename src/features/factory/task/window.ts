/**
 * Which part of a long conversation is in the page. It opens on the newest messages; reaching the
 * top of what is there brings the ones before it, without moving what is being read.
 */
export const CHUNK = 60;

export interface Shown {
  /** Index of the first message in the page. */
  from: number;
}

export const newest = (count: number): Shown => ({ from: Math.max(0, count - CHUNK) });

export const earlier = (shown: Shown): Shown => ({ from: Math.max(0, shown.from - CHUNK) });

/** So that message `index` is in the page, with a few before it. */
export const including = (shown: Shown, index: number): Shown =>
  index >= shown.from ? shown : { from: Math.max(0, index - 10) };

/** Whether new messages move the page: only when the reader is at the end and not writing. */
export const sticks = (atEnd: boolean, writing: boolean) => atEnd && !writing;
