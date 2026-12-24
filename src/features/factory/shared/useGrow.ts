import { useLayoutEffect, type RefObject } from "react";

/** A box grows with its lines up to here, then it scrolls. */
const HIGHEST = 160;

function fit(el: HTMLTextAreaElement, highest: number) {
  const { parentElement: around, scrollTop } = el;
  // The box is low while it is measured: the page around it must not move for that.
  const held = around?.style.minHeight ?? "";
  if (around) around.style.minHeight = `${around.offsetHeight}px`;
  el.style.height = "";
  const edges = el.offsetHeight - el.clientHeight;
  if (el.scrollHeight > el.clientHeight) el.style.height = `${Math.min(el.scrollHeight + edges, highest)}px`;
  el.style.overflowY = el.scrollHeight > el.clientHeight ? "auto" : "hidden";
  el.scrollTop = scrollTop;
  if (around) around.style.minHeight = held;
}

/** Every box somebody writes in is as high as its words, also after its width changes: no line is ever cut. */
export function useGrow(field: RefObject<HTMLTextAreaElement | null>, text: string, highest = HIGHEST) {
  useLayoutEffect(() => {
    if (field.current) fit(field.current, highest);
  }, [field, text, highest]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    let width = el.clientWidth;
    const resized = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit(el, highest);
    });
    resized.observe(el);
    return () => resized.disconnect();
  }, [field, highest]);
}
