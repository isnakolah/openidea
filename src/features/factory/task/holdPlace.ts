/**
 * What the person uses stays where it is on the screen. A page that gets shorter is scrolled back by the browser, and
 * everything on it moves; here the page keeps room at its end until the person scrolls away from it.
 */
import type { MouseEvent } from "react";

/** Longer than anything on the page takes to fold. */
const SETTLES_MS = 600;
/** Scrolling is over this long after its last step. */
const STILL_MS = 150;
/** The style of a page that can keep room: its padding at the end grows by this. */
const ROOM = "--room";

interface Hold {
  /** Room at the end of the page, in pixels. */
  room: number;
  /** What stays, and where; nothing once the page has settled. */
  stays: { el: Element; top: number } | null;
  /** From here on the room only gets less. */
  settled: boolean;
  stop: () => void;
}

const holds = new WeakMap<HTMLElement, Hold>();

/** The box that scrolls the page. */
export function scrollerOf(el: Element): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

function setRoom(scroller: HTMLElement, hold: Hold, room: number) {
  if (Math.abs(room - hold.room) < 1) return;
  hold.room = room;
  if (room > 0) scroller.style.setProperty(ROOM, `${Math.ceil(room)}px`);
  else scroller.style.removeProperty(ROOM);
}

/** Only as much room as keeps the page where it is scrolled to. */
function trim(scroller: HTMLElement, hold: Hold) {
  const own = scroller.scrollHeight - hold.room;
  setRoom(scroller, hold, Math.max(0, Math.min(hold.room, scroller.scrollTop + scroller.clientHeight - own)));
}

function correct(scroller: HTMLElement, { stays }: Hold) {
  if (!stays?.el.isConnected) return;
  const moved = stays.el.getBoundingClientRect().top - stays.top;
  if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
}

function begin(scroller: HTMLElement): Hold {
  holds.get(scroller)?.stop();
  let timer = 0;
  const watch = new ResizeObserver(() => {
    if (hold.stays) correct(scroller, hold);
    else if (hold.settled) trim(scroller, hold);
  });
  const settle = () => {
    clearTimeout(timer);
    hold.stays = null;
    hold.settled = true;
    trim(scroller, hold);
    if (hold.room === 0) hold.stop();
  };
  /** The person goes on: nothing is held against them. */
  const moved = () => void (hold.stays && settle());
  const scrolled = () => {
    if (hold.stays) return;
    clearTimeout(timer);
    timer = window.setTimeout(settle, STILL_MS);
  };
  const hold: Hold = {
    room: holds.get(scroller)?.room ?? 0,
    stays: null,
    settled: false,
    stop: () => {
      clearTimeout(timer);
      watch.disconnect();
      scroller.removeEventListener("scroll", scrolled);
      for (const type of HANDS) scroller.removeEventListener(type, moved, { capture: true });
      if (holds.get(scroller) === hold && hold.room === 0) holds.delete(scroller);
    },
  };
  for (const child of scroller.children) watch.observe(child);
  scroller.addEventListener("scroll", scrolled, { passive: true });
  for (const type of HANDS) scroller.addEventListener(type, moved, { capture: true, passive: true });
  timer = window.setTimeout(settle, SETTLES_MS);
  holds.set(scroller, hold);
  return hold;
}

const HANDS = ["wheel", "pointerdown", "keydown"] as const;

/**
 * Keeps `el` at `top` on the screen while the page changes around it, until it has settled or the person goes on.
 * Called before the change, or right after it with the place `el` had.
 */
export function holdPlace(el: Element, top = el.getBoundingClientRect().top): void {
  const scroller = scrollerOf(el);
  if (!scroller) return;
  const hold = begin(scroller);
  setRoom(scroller, hold, scroller.clientHeight);
  hold.stays = { el, top };
  correct(scroller, hold);
}

/** Whether something on the page is kept in its place right now. */
export const isHolding = (scroller: HTMLElement): boolean => !!holds.get(scroller)?.stays;

/** Lets the page be scrolled by code: nothing stays, and the room is given back once it is still. */
export function letGo(el: Element): void {
  const scroller = scrollerOf(el);
  const hold = scroller && holds.get(scroller);
  if (hold) hold.stays = null;
}

/**
 * On a page: whatever opens or closes a part of it stays under the pointer. A list that goes on at its end
 * (`data-goes-on`) is let grow. A text with its button at the end (`data-unfolds` around both) opens downwards: its
 * start stays, so that the reading goes on where it stopped.
 */
export function holdOnClick(e: MouseEvent<HTMLElement>): void {
  const button = (e.target as Element).closest("button[aria-expanded]:not([aria-haspopup])");
  if (!button || !e.currentTarget.contains(button) || button.hasAttribute("data-goes-on")) return;
  const text = button.parentElement!;
  const opens = text.hasAttribute("data-unfolds") && button.getAttribute("aria-expanded") === "false";
  holdPlace(opens ? text : button);
}
