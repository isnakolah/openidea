/** What a tooltip says, for the keyboard and a screen reader too: where the focus stops for it, and in words. */
import { useState, type FocusEvent, type KeyboardEvent } from "react";
import { tooltipAttrs } from "@/ui";

/** A tooltip that also shows on the focus of the keyboard, and that a screen reader reads. `text` is translated. */
export const keyTip = (text: string) => ({
  ...tooltipAttrs(text, undefined, true),
  "data-tooltip-focus": "",
  "aria-description": text,
});

const GROUP = "[data-rows], [role=table]";

function move(e: KeyboardEvent<HTMLElement>, across: boolean) {
  // Keys of a field or a link in the row are its own.
  if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const group = e.currentTarget.closest(GROUP);
  if (!group) return;
  const rows = [...group.querySelectorAll<HTMLElement>("[data-row]")].filter((r) => r.closest(GROUP) === group);
  const at = rows.indexOf(e.currentTarget);
  const steps: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 };
  if (across) Object.assign(steps, { ArrowRight: at + 1, ArrowLeft: at - 1 });
  const to = steps[e.key];
  if (to === undefined) return;
  e.preventDefault();
  rows[to]?.focus();
}

/**
 * Makes the rows of a table, or of what has `data-rows`, one tab stop with the arrow keys between them. While a row
 * has the focus of the keyboard, its tooltip shows, or its text when that is cut.
 */
export function useRowKeys(ids: readonly string[], across = false) {
  const [last, setLast] = useState<string | null>(null);
  const stop = last !== null && ids.includes(last) ? last : ids[0];
  return (id: string) => ({
    tabIndex: id === stop ? 0 : -1,
    "data-row": "",
    "data-tooltip-focus": "",
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => move(e, across),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.target === e.currentTarget) setLast(id);
    },
  });
}
