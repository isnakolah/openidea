/**
 * A `reviewThread` card opens its thread in the editor on its own once: the first time it shows,
 * the file opens at the thread's line (with the thread and its Suggested reply under it) without
 * taking the focus from the composer. Remembered per session and card across restarts.
 */
import { openPrLocation } from "../pr/open";

const SHOWN_KEY = "openidea.azureDevOps.reviewThreadShown.v1";
const SHOWN_CAP = 200;

function shownCards(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** Whether card `card` of session `task` has not opened its thread yet; remembers that it now has. */
export function firstSight(task: string, card: string): boolean {
  const key = `${task}:${card}`;
  const shown = shownCards();
  if (shown.includes(key)) return false;
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify([key, ...shown].slice(0, SHOWN_CAP)));
  } catch {
    // Without storage the thread may open again next time; nothing else depends on it.
  }
  return true;
}

/** Opens thread `threadId` at its line the first time the card shows; whether it did. */
export function openThreadOnFirstSight(
  task: string,
  card: string,
  pr: number,
  path: string,
  line0: number | null,
  threadId: number,
): boolean {
  if (!firstSight(task, card)) return false;
  void openPrLocation(pr, path, line0, threadId, { focus: false }).catch(() => {});
  return true;
}
