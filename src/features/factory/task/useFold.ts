/** A row that is too long for its page gives up what is also elsewhere, piece by piece, until the rest has room. */
import { useLayoutEffect, type RefObject } from "react";

const FOLDED = "data-folded";

/** Whether the last thing of `row` reaches over its end. */
function isOver(row: HTMLElement): boolean {
  const last = row.lastElementChild;
  if (!last) return false;
  const pad = Number.parseFloat(getComputedStyle(row).paddingInlineEnd) || 0;
  return last.getBoundingClientRect().right > row.getBoundingClientRect().right - pad + 0.5;
}

/** What may go, the first to go first: `data-folds` is its turn. The word of the status goes last. */
function turns(row: HTMLElement): HTMLElement[] {
  const all = [...row.querySelectorAll<HTMLElement>("[data-folds]")];
  const chip = row.querySelector<HTMLElement>("[data-chip]");
  return [...all.sort((a, b) => Number(a.dataset.folds) - Number(b.dataset.folds)), ...(chip ? [chip] : [])];
}

/** Marks with `data-folded` what has no room, and the row itself when not even that is enough. */
export function fold(row: HTMLElement): void {
  const all = turns(row);
  const had = document.activeElement;
  for (const el of [row, ...all]) el.removeAttribute(FOLDED);
  for (const el of [...all, row]) {
    if (!isOver(row)) break;
    el.setAttribute(FOLDED, "");
  }
  // The keyboard does not stay with something that is gone; the menu at the end has it.
  const gone = had instanceof HTMLElement && had !== row && had.closest(`[${FOLDED}]:not([data-chip])`);
  if (gone && gone !== row && row.contains(gone)) (row.lastElementChild as HTMLElement).focus({ preventScroll: true });
}

export function useFold(row: RefObject<HTMLElement | null>): void {
  // After every change of it: a name, a number and a view that came all take room.
  useLayoutEffect(() => {
    const el = row.current!;
    fold(el);
    const seen = new ResizeObserver(() => fold(el));
    for (const part of [el, ...el.children]) seen.observe(part);
    return () => seen.disconnect();
  });
}
