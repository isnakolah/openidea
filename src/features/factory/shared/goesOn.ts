/**
 * Says on a box that scrolls whether more follows below (`data-more-below`) or to the right (`data-more-right`):
 * macOS shows no scroll bar until somebody scrolls. The styles fade that edge. For a `ref`, which it cleans up after.
 */
export function goesOn(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return undefined;
  const look = () => {
    el.toggleAttribute("data-more-below", el.scrollHeight - el.clientHeight - el.scrollTop > 1);
    el.toggleAttribute("data-more-right", el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
  };
  const sized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
  const watch = () => {
    sized?.disconnect();
    for (const part of [el, ...el.children]) sized?.observe(part);
    look();
  };
  const changed = new MutationObserver(watch);
  changed.observe(el, { childList: true });
  el.addEventListener("scroll", look, { passive: true });
  watch();
  return () => {
    changed.disconnect();
    sized?.disconnect();
    el.removeEventListener("scroll", look);
  };
}
