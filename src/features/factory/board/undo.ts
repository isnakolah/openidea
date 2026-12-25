import { notifications } from "@/workbench/contributions";

/** ⌘Z on the board takes back what the status bar just said was done; in a text field it is about the words. */
export const undoOnBoard = (focused: Element): boolean =>
  !focused.closest("input, textarea, [contenteditable]") &&
  !!focused.closest("[data-factory-board]") &&
  !!notifications().undoShown?.();
