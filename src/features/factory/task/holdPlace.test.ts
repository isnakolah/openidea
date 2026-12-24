import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdPlace } from "./holdPlace";

const HIGH = 400;
let scroller: HTMLElement;
let head: HTMLElement;
/** How long the page is without the room it keeps. */
let long = 1000;

beforeEach(() => {
  vi.useFakeTimers();
  long = 1000;
  document.body.innerHTML = `<div style="overflow-y:auto"><header></header></div>`;
  scroller = document.body.firstElementChild as HTMLElement;
  head = scroller.querySelector("header")!;
  const room = () => Number.parseInt(scroller.style.getPropertyValue("--room")) || 0;
  let top = 0;
  Object.defineProperties(scroller, {
    clientHeight: { get: () => HIGH },
    scrollHeight: { get: () => long + room() },
    // A page is never scrolled past its end.
    scrollTop: { get: () => Math.min(top, long + room() - HIGH), set: (v: number) => (top = v) },
  });
  vi.spyOn(head, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 700 - scroller.scrollTop, 100, 20));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

it("keeps a place on the screen when the page gets too short for it", () => {
  scroller.scrollTop = 600;
  const top = head.getBoundingClientRect().top;
  long = 720;
  expect(head.getBoundingClientRect().top).not.toBe(top);
  holdPlace(head, top);
  expect(head.getBoundingClientRect().top).toBe(top);
  vi.advanceTimersByTime(1000);
  expect(head.getBoundingClientRect().top).toBe(top);
  // Only as much room as that takes.
  expect(scroller.style.getPropertyValue("--room")).toBe("280px");
});

it("gives the room back when the person scrolls away", () => {
  scroller.scrollTop = 600;
  long = 720;
  holdPlace(head, 100);
  vi.advanceTimersByTime(1000);
  scroller.scrollTop = 100;
  scroller.dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(1000);
  expect(scroller.style.getPropertyValue("--room")).toBe("");
});
