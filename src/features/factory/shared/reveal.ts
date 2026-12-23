/**
 * Brings a part of a task's page into view. In a narrow tab the message box lies over the end of
 * the page, where the browser takes what is behind it for visible.
 */
const ROOM = 8;

function scrollerOf(el: Element): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

/** Moves the page on when the message box lies over `el`. */
export function uncover(el: Element): void {
  const scroller = scrollerOf(el);
  const box = scroller?.querySelector("[data-activity-box]");
  if (!scroller || !box || box.contains(el)) return;
  const at = el.getBoundingClientRect();
  const over = at.bottom + ROOM - box.getBoundingClientRect().top;
  // The beginning of something higher than the page stays in view.
  const most = at.top - ROOM - scroller.getBoundingClientRect().top;
  if (over > 0 && most > 0) scroller.scrollBy({ top: Math.min(over, most), behavior: "instant" });
}

export function reveal(el: Element, block: "nearest" | "end" = "nearest"): void {
  el.scrollIntoView({ block });
  uncover(el);
}
