/**
 * The page is a native view above the IDE's own page, so nothing of the IDE can draw over it.
 * While a popup, menu, dialog or tooltip overlaps the pane, the pane shows a still frame of the
 * page instead; the live page returns when it closes. One watcher serves every browser pane.
 */
import { useSyncExternalStore } from "react";
import { useContextKeys } from "@/platform/context";
import { layerElements } from "@/ui/popupState";
import { intersects, type Rect } from "./model";

const panes = new Map<HTMLElement, boolean>();
const subscribers = new Set<() => void>();
let frame = 0;
let observer: MutationObserver | null = null;
let offContext: (() => void) | null = null;

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

function overlaps(el: Element, pane: HTMLElement, area: Rect, depth: number): boolean {
  if (el.contains(pane) || el.tagName === "SCRIPT" || el.tagName === "STYLE") return false;
  const r = rectOf(el);
  if (r.right > r.left && r.bottom > r.top) return intersects(area, r) && getComputedStyle(el).visibility !== "hidden";
  // A portal's wrapper may have no size of its own; its fixed-position children do.
  return depth < 2 && [...el.children].some((child) => overlaps(child, pane, area, depth + 1));
}

/** Portaled overlays (direct children of `body` other than the app) and open layers. */
function candidates(): Element[] {
  const root = document.getElementById("root");
  return [...[...document.body.children].filter((el) => el !== root), ...layerElements()];
}

function check() {
  frame = 0;
  const found = candidates();
  let changed = false;
  for (const [pane, covered] of panes) {
    const area = rectOf(pane);
    const now = found.some((el) => overlaps(el, pane, area, 0));
    if (now !== covered) {
      panes.set(pane, now);
      changed = true;
    }
  }
  if (changed) subscribers.forEach((fn) => fn());
  // Overlays move and close without a DOM change of `body` (a popup inside the app): keep
  // looking while one is open or covers a pane.
  if (panes.size && (useContextKeys.getState().popupOpen || [...panes.values()].some(Boolean))) schedule();
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(check);
}

function start() {
  observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: false, attributes: false });
  offContext = useContextKeys.subscribe((s, prev) => {
    if (s.popupOpen !== prev.popupOpen) schedule();
  });
}

function stop() {
  observer?.disconnect();
  observer = null;
  offContext?.();
  offContext = null;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

/** Watches `pane`; the returned function stops. */
function watch(pane: HTMLElement): () => void {
  if (!panes.size) start();
  panes.set(pane, false);
  schedule();
  return () => {
    panes.delete(pane);
    if (!panes.size) stop();
  };
}

/** Whether an IDE overlay covers `pane` now. */
export function useCovered(pane: HTMLElement | null): boolean {
  return useSyncExternalStore(
    (notify) => {
      subscribers.add(notify);
      const unwatch = pane ? watch(pane) : undefined;
      return () => {
        subscribers.delete(notify);
        unwatch?.();
      };
    },
    () => (pane ? (panes.get(pane) ?? false) : false),
  );
}
