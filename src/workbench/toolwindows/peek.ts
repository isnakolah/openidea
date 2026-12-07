/**
 * Peeking a closed side tool window: resting the pointer on its stripe button slides it over
 * the editor (as an undocked window, so the editor doesn't reflow) without taking focus. It
 * stays while the pointer is on the button or the window, keeps its state for the next peek,
 * and closes once the pointer has left both. Clicking the button opens it for good.
 */
import { create } from "zustand";
import { focusEditor } from "../focus";
import { useToolWindowLayout } from "./store";

/** Rest this long on a stripe button before its window slides in. */
export const PEEK_OPEN_MS = 300;
/** Out of the button and the window this long before it closes: room to cross the gap between them. */
export const PEEK_CLOSE_MS = 300;

interface PeekState {
  /** The tool window peeked at. */
  id: string | null;
}

export const usePeek = create<PeekState>(() => ({ id: null }));

let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
/** The pointer is on the stripe button or the peeked window. */
let inside = false;

/** A menu, popup or dialog is open (one the peeked window opened lives outside it). */
function popupOpen(): boolean {
  return (
    typeof document !== "undefined" &&
    !!document.querySelector('[role="menu"], [role="listbox"], [role="dialog"][aria-modal="true"]')
  );
}

/** The pointer rests on the stripe button of `id`, whose window is closed. */
export function peekEnter(id: string) {
  inside = true;
  clearTimeout(closeTimer);
  if (usePeek.getState().id === id) return;
  clearTimeout(openTimer);
  openTimer = setTimeout(() => {
    if (!inside) return;
    // Mounted from now on, so the next peek finds the window as it was left.
    useToolWindowLayout.setState((s) => (s.mounted.has(id) ? s : { mounted: new Set([...s.mounted, id]) }));
    usePeek.setState({ id });
  }, PEEK_OPEN_MS);
}

/** The pointer is over the peeked window. */
export function peekHold() {
  inside = true;
  clearTimeout(closeTimer);
}

/** The pointer left the stripe button or the peeked window. */
export function peekLeave() {
  inside = false;
  clearTimeout(openTimer);
  if (!usePeek.getState().id) return;
  clearTimeout(closeTimer);
  const close = () => {
    if (inside) return;
    // Choosing in a menu the window opened: it closes once the menu has.
    if (popupOpen()) {
      closeTimer = setTimeout(close, PEEK_CLOSE_MS);
      return;
    }
    endPeek();
  };
  closeTimer = setTimeout(close, PEEK_CLOSE_MS);
}

/** Closes the peek now (the button was clicked, Escape); focus inside it goes back to the editor. */
export function endPeek() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  const id = usePeek.getState().id;
  if (!id) return;
  const hadFocus =
    typeof document !== "undefined" &&
    document.activeElement?.closest?.("[data-toolwindow]")?.getAttribute("data-toolwindow") === id;
  usePeek.setState({ id: null });
  if (hadFocus) focusEditor();
}
