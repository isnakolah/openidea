/**
 * The page is a native view above the IDE's own page, so nothing of the IDE can draw over it.
 * While a popup, menu, dialog, tooltip or peeked tool window overlaps the page, the pane shows a
 * still frame of it instead; the live page returns when the overlay has gone. One watcher serves
 * every browser pane.
 *
 * No frame may show neither picture, or both out of step: the still frame is taken while the
 * page still shows, the page hides only once the still frame is on screen, and on the way back
 * the page shows before the still frame goes. The overlay must stay away a moment before the
 * page returns, so one that flaps (a menu bar, a tooltip, a peek crossing its gap) doesn't flash
 * it. While covered, the still frame follows the page's changes at a calm rate, taken from the
 * hidden page; the page never shows until the overlay has gone.
 */
import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import { useContextKeys } from "@/platform/context";
import { commands, isTauri } from "@/platform/ipc";
import { floatingElements, layerElements, onFloatingChange } from "@/ui/popupState";
import { SLOTS } from "@/workbench/toolwindows/store";
import { intersects, type Rect } from "./model";
import { framePresenter as presenter, type Frame, type FrameWant } from "./native";

/** The overlay must be gone this long before the live page returns. */
const UNCOVER_MS = 150;
/** The longest the page stays shown waiting for its still frame to reach the screen. */
const STILL_WAIT_MS = 600;
/** Frames between a picture being ready and the swap that relies on it being on screen. */
const PAINT_FRAMES = 2;
/** A covered page's still frame is retaken once its changes have been quiet this long… */
const REFRESH_QUIET_MS = 300;
/** …or this long after they began, and never more often than every `REFRESH_EVERY_MS`. */
const REFRESH_LATEST_MS = 2000;
const REFRESH_EVERY_MS = 1000;
/** A retaken still frame this much smaller (as JPEG) than the one shown is taken for blank. */
const BLANK_RATIO = 0.2;
/** A page covered this long is reported to the log, once per cover, with what covers it. */
const REPORT_MS = 5000;

/**
 * `live`: the page shows. `capturing`: an overlay arrived; the still frame is being taken while
 * the page shows. `covering`: the still frame is up; the page hides once it is on screen.
 * `covered`: the still frame shows. `revealing`: the overlay has gone; the page shows again
 * under the still frame, which goes once the page is on screen.
 */
type Phase = "live" | "capturing" | "covering" | "covered" | "revealing";

interface Watched {
  refs: number;
  phase: Phase;
  /** What `useCovered` answers: the pane shows its still frame. */
  covered: boolean;
  /** The view this cover is about. */
  view: number | null;
  /** Bumped on each phase change: a step that answers late sees it changed and stops. */
  token: number;
  since: number;
  /** When this cover began; null once it is reported. */
  coveredAt: number | null;
  /** Since when the overlay has been gone. */
  clearSince: number | null;
  /** The page showed when the cover began, so it shows again after. */
  liveShown: boolean;
  /** The page had the keyboard when the cover began: what the IDE had focused then. Undefined: it hadn't. */
  keyboard: Element | null | undefined;
  /** `covering`: the page stays shown until its still frame is on screen. */
  hold: boolean;
  /** `revealing`: the page shows again. */
  reveal: boolean;
  /** The still frame's image, as the pane shows it. */
  still: string | null;
  /** The watcher frame from which the pending swap may happen. */
  readyAt: number | null;
  waiting: boolean;
  changedFirst: number | null;
  changedLast: number | null;
  refreshedAt: number;
  refreshing: boolean;
}

const panes = new Map<HTMLElement, Watched>();
/** The view each pane is about now, for panes that say so: another tab may be chosen from a menu over the page. */
const paneViews = new WeakMap<HTMLElement, number | null>();
const subscribers = new Set<() => void>();
/**
 * Views to evaluate again next frame: kept hidden because an overlay lies over where they would
 * show, or just revealed (their pane may no longer want the page, e.g. its app stopped).
 */
const recheck = new Set<number>();
let frame = 0;
let frameCount = 0;
let observer: MutationObserver | null = null;
let offContext: (() => void) | null = null;
let offFloating: (() => void) | null = null;
/**
 * Floating elements the user clicked past: a balloon may stay for long, and its page must stay
 * usable. They are in the notifications list as well.
 */
const passed = new WeakSet<Element>();

const now = () => performance.now();
/** How `BrowserEditor` shows a still frame's JPEG. */
const imageUrl = (data: string) => `data:image/jpeg;base64,${data}`;

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};
const frameRect = (f: Frame): Rect => ({ left: f.x, top: f.y, right: f.x + f.width, bottom: f.y + f.height });
const centerIn = (f: Frame, r: Rect) => {
  const x = f.x + f.width / 2;
  const y = f.y + f.height / 2;
  return x > r.left && x < r.right && y > r.top && y < r.bottom;
};

/** Laid out without being on screen: a kept editor tab behind the shown one is, under `content-visibility: hidden`. */
const isSkipped = (el: Element) => typeof el.checkVisibility === "function" && !el.checkVisibility();

function overlaps(el: Element, pane: HTMLElement | null, area: Rect, depth: number): boolean {
  if ((pane && el.contains(pane)) || el.tagName === "SCRIPT" || el.tagName === "STYLE") return false;
  // A popup sits unplaced (and transparent) at the corner until its first placement.
  if (el.hasAttribute("data-popup") && !el.hasAttribute("data-positioned")) return false;
  const r = rectOf(el);
  if (r.right > r.left && r.bottom > r.top)
    return intersects(area, r) && !isSkipped(el) && getComputedStyle(el).visibility !== "hidden";
  // A portal's wrapper may have no size of its own; its fixed-position children do.
  return depth < 2 && [...el.children].some((child) => overlaps(child, pane, area, depth + 1));
}

const TOOL_WINDOW_AREAS = SLOTS.map((slot) => `[data-slot="${slot}"]`).join(",");

/**
 * Portaled overlays (direct children of `body` other than the app), open layers, and tool-window
 * areas: an undocked or peeked one lies over the editor, docked ones sit beside it.
 */
function candidates(): Element[] {
  const root = document.getElementById("root");
  return [
    ...[...document.body.children].filter((el) => el !== root),
    ...layerElements(),
    ...floatingElements().filter((el) => !passed.has(el)),
    ...document.querySelectorAll(TOOL_WINDOW_AREAS),
  ];
}

const overlaid = (pane: HTMLElement | null, area: Rect, found = candidates()) =>
  found.some((el) => overlaps(el, pane, area, 0));

function paneShows(pane: HTMLElement): boolean {
  if (!pane.isConnected) return false;
  const r = rectOf(pane);
  return r.right > r.left && r.bottom > r.top && !isSkipped(pane);
}

/** The view whose page lies in `pane` and shows, or is about to. */
function viewIn(pane: HTMLElement): number | null {
  if (!paneShows(pane)) return null;
  const r = rectOf(pane);
  for (const view of presenter.views()) {
    const want = presenter.wanted(view);
    if (!want || !presenter.hasArea(want.frame) || !centerIn(want.frame, r)) continue;
    if (want.visible || presenter.shown(view)) return view;
  }
  return null;
}

function paneAt(f: Frame): HTMLElement | null {
  for (const pane of panes.keys()) if (paneShows(pane) && centerIn(f, rectOf(pane))) return pane;
  return null;
}

function ownerOf(view: number): Watched | undefined {
  for (const w of panes.values()) if (w.view === view && w.phase !== "live") return w;
  return undefined;
}

/** Whether `view` shows: what its pane asks, unless a cover decides. */
function gate(view: number, want: FrameWant): boolean {
  const owner = ownerOf(view);
  if (owner) {
    switch (owner.phase) {
      case "capturing":
        // Stays as it is while its still frame is taken: shown, or hidden.
        return want.visible && presenter.shown(view);
      case "covering":
        return owner.hold;
      case "covered":
        return false;
      case "revealing":
        return owner.reveal;
    }
  }
  if (!want.visible) return false;
  if (presenter.shown(view)) return true;
  // About to show (a pane opened, or its tab shown, while a popup is open): not over an overlay.
  if (overlaid(paneAt(want.frame), frameRect(want.frame))) {
    recheck.add(view);
    schedule();
    return false;
  }
  return true;
}

presenter.setGate(gate);
presenter.onPageChange((view) => {
  for (const w of panes.values()) {
    if (w.view !== view || w.phase === "live") continue;
    const t = now();
    w.changedFirst ??= t;
    w.changedLast = t;
    schedule();
  }
});

function setCovered(w: Watched, covered: boolean) {
  if (w.covered === covered) return;
  w.covered = covered;
  subscribers.forEach((fn) => fn());
}

function enter(w: Watched, phase: Phase): number {
  w.phase = phase;
  w.since = now();
  w.readyAt = null;
  w.waiting = false;
  return ++w.token;
}

function beginCover(pane: HTMLElement, w: Watched, view: number) {
  const token = enter(w, "capturing");
  w.view = view;
  w.coveredAt = w.since;
  w.clearSince = null;
  w.liveShown = presenter.wanted(view)?.visible ?? false;
  w.keyboard = presenter.keyboard(view);
  w.changedFirst = w.changedLast = null;
  recheck.delete(view);
  // Taken while the page still shows (a hidden page's picture may be stale).
  const capture =
    presenter.shown(view) || w.liveShown ? presenter.capture(view).catch(() => null) : Promise.resolve(null);
  void capture.then((data) => {
    if (w.token !== token || panes.get(pane) !== w) return;
    w.still = data ? imageUrl(data) : null;
    if (data) presenter.offerStill(view, data);
    enter(w, "covering");
    w.hold = presenter.shown(view) && w.still !== null;
    w.refreshedAt = now();
    setCovered(w, true);
    if (w.hold) void presenter.apply(view);
    else enterCovered(w);
    schedule();
  });
}

function enterCovered(w: Watched) {
  enter(w, "covered");
  if (w.view !== null) void presenter.apply(w.view);
}

/** The page of a pane that went away or shows another one meanwhile stays hidden. */
const stillItsPage = (pane: HTMLElement, w: Watched) =>
  paneShows(pane) && (!paneViews.has(pane) || paneViews.get(pane) === w.view);

function beginReveal(pane: HTMLElement, w: Watched) {
  const token = enter(w, "revealing");
  const view = w.view;
  w.reveal = view !== null && w.liveShown && stillItsPage(pane, w);
  if (view === null || !w.reveal) return finishReveal(w);
  void presenter.apply(view).then(() => {
    if (w.token === token) w.readyAt = frameCount + PAINT_FRAMES;
  });
}

/** Hiding the page took the keyboard from it: it goes back, unless the user has gone on elsewhere. */
function giveKeyboardBack(w: Watched, view: number) {
  const { keyboard } = w;
  if (keyboard === undefined) return;
  const at = document.activeElement;
  if (at === null || at === document.body || at === keyboard) void presenter.focus(view).catch(() => {});
}

function finishReveal(w: Watched) {
  const view = w.view;
  if (view !== null && w.reveal) giveKeyboardBack(w, view);
  enter(w, "live");
  w.view = null;
  w.still = null;
  w.clearSince = null;
  // The pane asks for the page now; what already shows answers it without a native call. Next
  // frame, once the pane has rendered, its wish counts again even if it didn't change.
  setCovered(w, false);
  if (view !== null) recheck.add(view);
  schedule();
}

function abortCover(w: Watched) {
  const view = w.view;
  enter(w, "live");
  w.view = null;
  w.still = null;
  if (view !== null) void presenter.apply(view);
}

function stillIn(pane: HTMLElement, src: string | null): HTMLImageElement | null {
  if (!src) return null;
  for (const img of pane.querySelectorAll("img")) if (img.getAttribute("src") === src) return img;
  return null;
}

const decoded = (img: HTMLImageElement): Promise<unknown> =>
  typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();

function waitForStill(pane: HTMLElement, w: Watched, t: number) {
  if (t - w.since > STILL_WAIT_MS) return enterCovered(w);
  if (w.readyAt !== null) {
    if (frameCount >= w.readyAt) enterCovered(w);
    return;
  }
  if (w.waiting) return;
  const img = stillIn(pane, w.still);
  if (!img) return;
  w.waiting = true;
  const token = w.token;
  void decoded(img).then(() => {
    if (w.token === token) w.readyAt = frameCount + PAINT_FRAMES;
  });
}

/** Retakes the still frame of a covered page that changed, and swaps it in once decoded. */
async function refresh(pane: HTMLElement, w: Watched, view: number) {
  const token = w.token;
  w.refreshing = true;
  w.changedFirst = w.changedLast = null;
  try {
    const data = await presenter.capture(view);
    const next = imageUrl(data);
    if (w.token !== token || next === w.still) return;
    // A small fraction of the shown frame's size is most likely a blank picture of the hidden
    // page: keep the frame shown rather than flash it white.
    if (w.still && next.length < w.still.length * BLANK_RATIO) return;
    const preload = new Image();
    preload.src = next;
    await decoded(preload);
    const img = stillIn(pane, w.still);
    if (w.token !== token || !img) return;
    img.src = next;
    w.still = next;
  } catch {
    // The page didn't answer: the still frame stays as it was.
  } finally {
    w.refreshing = false;
    w.refreshedAt = now();
  }
}

function maybeRefresh(pane: HTMLElement, w: Watched, t: number) {
  if (w.refreshing || w.changedFirst === null || w.view === null || !w.still) return;
  const calm = t - (w.changedLast ?? t) >= REFRESH_QUIET_MS || t - w.changedFirst >= REFRESH_LATEST_MS;
  if (calm && t - w.refreshedAt >= REFRESH_EVERY_MS) void refresh(pane, w, w.view);
}

function step(pane: HTMLElement, w: Watched, over: boolean, view: number | null, t: number) {
  switch (w.phase) {
    case "live":
      if (over && view !== null) beginCover(pane, w, view);
      return;
    case "capturing":
      if (!over) abortCover(w);
      return;
    case "revealing":
      if (over) {
        // Back before the page took over: the still frame never left.
        w.clearSince = null;
        enterCovered(w);
      } else if (w.readyAt !== null && frameCount >= w.readyAt) {
        finishReveal(w);
      }
      return;
    case "covering":
    case "covered":
      if (!over) {
        w.clearSince ??= t;
        if (t - w.clearSince >= UNCOVER_MS || !paneShows(pane)) beginReveal(pane, w);
        return;
      }
      w.clearSince = null;
      if (w.phase === "covering") waitForStill(pane, w, t);
      else maybeRefresh(pane, w, t);
  }
}

/** `div.menu[data-popup][role="menu"] 500,30 280×270`; texts of the user (labels, tooltips) stay out of the log. */
function describe(el: Element): string {
  const attributes = [...el.attributes]
    .filter(({ name }) => name === "id" || name === "role" || (name.startsWith("data-") && !name.includes("tooltip")))
    .map(({ name, value }) => (value ? `[${name}="${value.slice(0, 40)}"]` : `[${name}]`));
  const r = rectOf(el);
  const place = [r.left, r.top, r.right - r.left, r.bottom - r.top].map(Math.round);
  return `${[el.tagName.toLowerCase(), ...el.classList].join(".")}${attributes.join("")} ${place[0]},${place[1]} ${place[2]}×${place[3]}`;
}

/** A page that stays a picture can't be used, and nothing on screen may say why: the log does. */
function report(pane: HTMLElement, w: Watched, area: Rect | null, found: Element[], t: number) {
  if (w.coveredAt === null || t - w.coveredAt < REPORT_MS) return;
  const seconds = Math.round((t - w.coveredAt) / 1000);
  w.coveredAt = null;
  if (!isTauri()) return;
  const over = area ? found.filter((el) => overlaps(el, pane, area, 0)) : [];
  const why = over.length ? `under ${[...new Set(over)].slice(0, 5).map(describe).join("; ")}` : "with nothing over it";
  const message = `browser page ${w.view} still covered after ${seconds} s (${w.phase}), ${why}`;
  void commands.logFrontend(over.length ? "info" : "warn", message).catch(() => {});
}

function check() {
  frame = 0;
  frameCount++;
  const t = now();
  for (const view of [...recheck]) {
    recheck.delete(view);
    void presenter.apply(view);
  }
  const found = candidates();
  for (const [pane, w] of panes) {
    const view = w.phase === "live" ? viewIn(pane) : w.view;
    const want = view === null ? undefined : presenter.wanted(view);
    const over =
      !!want && presenter.hasArea(want.frame) && paneShows(pane) && overlaid(pane, frameRect(want.frame), found);
    step(pane, w, over, view, t);
    if (w.phase !== "live") report(pane, w, want ? frameRect(want.frame) : null, found, t);
  }
  // Overlays move and close without a DOM change of `body` (a popup inside the app): keep
  // looking while one is open, covers a pane, or keeps a page hidden.
  if (
    recheck.size ||
    (panes.size && (useContextKeys.getState().popupOpen || [...panes.values()].some((w) => w.phase !== "live")))
  )
    schedule();
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(check);
}

function start() {
  observer = new MutationObserver(schedule);
  // Portals come and go as children of `body`; tool windows peek, undock and close by attribute.
  const toolWindows = { subtree: true, attributes: true, attributeFilter: ["hidden", "data-peek"] };
  const root = document.getElementById("root");
  if (root) {
    observer.observe(document.body, { childList: true });
    observer.observe(root, toolWindows);
  } else {
    observer.observe(document.body, { childList: true, ...toolWindows });
  }
  offContext = useContextKeys.subscribe((s, prev) => {
    if (s.popupOpen !== prev.popupOpen) schedule();
  });
  offFloating = onFloatingChange(schedule);
  window.addEventListener("resize", schedule);
  document.addEventListener("pointerdown", onPointerDown, true);
}

/**
 * A click on a still frame means its page: what merely floats over it goes under, and the page gets
 * the keyboard. A click anywhere else but in what covers the page takes the keyboard there for good.
 */
function onPointerDown(e: PointerEvent) {
  const target = e.target as Element;
  for (const [pane, w] of panes) {
    if (w.phase === "live") continue;
    if (stillIn(pane, w.still)?.contains(target)) w.keyboard = document.activeElement;
    else if (!candidates().some((el) => el.contains(target) && overlaps(el, pane, rectOf(pane), 0)))
      w.keyboard = undefined;
    if (!pane.contains(target)) continue;
    const area = rectOf(pane);
    for (const el of floatingElements()) if (!el.contains(target) && overlaps(el, pane, area, 0)) passed.add(el);
    schedule();
  }
}

function stop() {
  observer?.disconnect();
  observer = null;
  offContext?.();
  offContext = null;
  offFloating?.();
  offFloating = null;
  window.removeEventListener("resize", schedule);
  document.removeEventListener("pointerdown", onPointerDown, true);
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

const fresh = (): Watched => ({
  refs: 1,
  phase: "live",
  covered: false,
  view: null,
  token: 0,
  since: 0,
  coveredAt: null,
  clearSince: null,
  liveShown: false,
  keyboard: undefined,
  hold: false,
  reveal: false,
  still: null,
  readyAt: null,
  waiting: false,
  changedFirst: null,
  changedLast: null,
  refreshedAt: 0,
  refreshing: false,
});

/** Watches `pane` (counted: the pane keeps its state while any watcher remains); the returned function stops. */
function watch(pane: HTMLElement): () => void {
  if (!panes.size) start();
  const known = panes.get(pane);
  if (known) known.refs++;
  else panes.set(pane, fresh());
  schedule();
  let done = false;
  return () => {
    const w = panes.get(pane);
    if (done || !w) return;
    done = true;
    if (--w.refs > 0) return;
    panes.delete(pane);
    w.token++;
    if (w.view !== null && w.phase !== "live") void presenter.apply(w.view);
    if (!panes.size) stop();
  };
}

/** Whether `pane`, which is about `view`, shows its still frame now, an IDE overlay covering its page. */
export function useCovered(pane: HTMLElement | null, view?: number | null): boolean {
  useLayoutEffect(() => {
    if (pane && view !== undefined) paneViews.set(pane, view);
  }, [pane, view]);
  // Stable per pane: a new function would resubscribe on every render of the pane.
  const subscribe = useCallback(
    (notify: () => void) => {
      subscribers.add(notify);
      const unwatch = pane ? watch(pane) : undefined;
      return () => {
        subscribers.delete(notify);
        unwatch?.();
      };
    },
    [pane],
  );
  return useSyncExternalStore(subscribe, () => (pane ? (panes.get(pane)?.covered ?? false) : false));
}
