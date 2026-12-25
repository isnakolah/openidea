/** The editor area gives a tab the keyboard at the box around its page. From there it goes on to a control. */
import { useEffect, type RefObject } from "react";
import { usePaneShown } from "@/workbench/contributions";

const BOX = "[data-editor-focus]";
/** Where a page wants the keyboard, in order: what it marks, the card the arrows start from, its first button. */
const FIRST = ["[data-page-first]", '[data-card] > button[tabindex="0"]', "button"];

/** Nobody has the keyboard: neither a control nor another part of the window. */
export function isNowhere(page: Element | null | undefined): boolean {
  const at = document.activeElement;
  return !at || at === document.body || (!!page && (at === page || (at.matches(BOX) && at.contains(page))));
}

/** Puts the keyboard on the first control of `page` that takes it. */
export function landOn(page: Element | null | undefined): boolean {
  for (const selector of FIRST)
    for (const el of page?.querySelectorAll<HTMLElement>(selector) ?? []) {
      if (el.closest("[hidden], [inert], [aria-hidden='true']")) continue;
      el.focus({ preventScroll: true });
      if (document.activeElement === el) return true;
    }
  return false;
}

/** Hands the keyboard on whenever the tab gets it: when it is opened, picked, or come back to from a tool window. */
export function useKeyboardFromTab(page: RefObject<HTMLElement | null>): void {
  const shown = usePaneShown();
  useEffect(() => {
    const box = page.current?.closest<HTMLElement>(BOX);
    if (!shown || !box) return;
    // A press beside the page gives the box the focus, too, and is no wish for a button.
    let pressing = false;
    const onDown = () => void (pressing = true);
    const onUp = () => void (pressing = false);
    const onFocus = (e: FocusEvent) => {
      if (e.target === box && !pressing) landOn(page.current);
    };
    box.addEventListener("pointerdown", onDown, true);
    box.addEventListener("focus", onFocus);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    // A press that ends outside the window sends nothing here.
    window.addEventListener("blur", onUp);
    if (document.activeElement === box) landOn(page.current);
    return () => {
      box.removeEventListener("pointerdown", onDown, true);
      box.removeEventListener("focus", onFocus);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", onUp);
    };
  }, [page, shown]);
}
