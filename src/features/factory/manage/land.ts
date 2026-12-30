/**
 * Focuses what a link or a button led to, also when the area around it takes the focus for the tab it has just opened.
 * `from`: what stands in that area, for a popup that is drawn elsewhere.
 */
export function land(
  el: HTMLElement | null | undefined,
  focus = (at: HTMLElement) => at.focus({ preventScroll: true }),
  from: Element | null | undefined = el,
) {
  if (!el) return;
  const again = () => focus(el);
  again();
  const host = from?.closest("[data-editor-focus]");
  host?.addEventListener("focus", again, { once: true });
  setTimeout(() => host?.removeEventListener("focus", again), 1000);
}
