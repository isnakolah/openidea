import { useLayoutEffect, useRef, type FocusEvent } from "react";

const NEXT = [
  '[data-factory-board] [data-card] > button[tabindex="0"]',
  '[data-work-view][aria-current="page"]',
] as const;

/** For what goes away with the button that was pressed: the keyboard goes on in what the tab shows. */
export function useKeyboardGoesOn() {
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    inside.current = false;
    // The first that takes it: a tab that is kept but hidden does not.
    for (const next of NEXT.flatMap((at) => [...document.querySelectorAll<HTMLElement>(at)])) {
      next.focus({ preventScroll: true });
      if (document.activeElement === next) return;
    }
  });
  return {
    onFocus: () => {
      inside.current = true;
    },
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) inside.current = false;
    },
  };
}
