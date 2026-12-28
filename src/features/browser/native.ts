/**
 * The desktop commands of the built-in browser (`src-tauri/src/commands/browser.rs`). They are
 * called by name until `pnpm gen:bindings` adds them to the generated bindings.
 */
import { Channel } from "@tauri-apps/api/core";
import { callDesktop } from "@/platform/ipc";
import type { CaptureCall, DesignScheme } from "@/bindings";
import type { Access, ConsoleEntry, LoadReport, LoadState, NetworkBody, NetworkEntry } from "./model";

export type BrowserEvent =
  | { type: "navigation"; url: string; title: string; canGoBack: boolean; canGoForward: boolean; loading: boolean }
  | { type: "load"; report: LoadReport }
  | { type: "progress"; value: number }
  | { type: "loadFailed"; url: string; message: string }
  | { type: "console"; entry: ConsoleEntry }
  | { type: "network"; entry: NetworkEntry }
  | { type: "userInput" }
  | { type: "shortcut"; key: string; code: string; meta: boolean; shift: boolean; alt: boolean; ctrl: boolean }
  | { type: "focus"; focused: boolean }
  | { type: "blocked"; url: string; site: string }
  /** A link that leaves its tab: shown, behind it (⌘-click), or in the default browser (⌥-click). */
  | { type: "newTab"; url: string; place: "front" | "behind" | "outside" }
  | { type: "crashed" };

export interface BrowserRead {
  url: string;
  title: string;
  text: string;
  count: number;
}

export interface BrowserAction {
  ok: boolean;
  tookOver: boolean;
  message: string;
  element: string;
}

export interface SiteDataRecord {
  name: string;
  kinds: ("cookies" | "localStorage" | "sessionStorage" | "indexedDb" | "cache" | "serviceWorkers" | "other")[];
}

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Of its corners. */
  radius?: number;
  zoom: number;
}

/** A page nobody sees, for a capture of the design book. */
export interface CaptureView {
  width: number;
  height: number;
  scheme: DesignScheme;
  /** Without the project's cookies and storage. */
  fresh: boolean;
  /** Where chance starts. */
  seed: number;
  /** Milliseconds since 1970 the page's clock begins at; null: the real time. */
  clock: number | null;
}

/** What the pane asks of a view: where it sits, and whether it shows. */
export interface FrameWant {
  frame: Frame;
  visible: boolean;
}

/** Decides whether a view shows (the still frame steps in while an overlay covers it). */
type FrameGate = (view: number, want: FrameWant) => boolean;

const wants = new Map<number, FrameWant>();
/** The state each view's native side has: `hidden`, or the frame it shows at. */
const applied = new Map<number, string>();
const inFlight = new Set<number>();
const queued = new Set<number>();
const settledWaiters = new Map<number, (() => void)[]>();
let gate: FrameGate = (_view, want) => want.visible;

const hasArea = (f: Frame) => {
  const zoom = f.zoom > 0 ? f.zoom : 1;
  return f.width * zoom >= 1 && f.height * zoom >= 1;
};
const stateKey = (f: Frame, visible: boolean) =>
  visible ? `${f.x},${f.y},${f.width},${f.height},${f.radius ?? 0},${f.zoom}` : "hidden";

function settle(view: number) {
  settledWaiters
    .get(view)
    ?.splice(0)
    .forEach((done) => done());
}

/**
 * Sends a view's latest wanted state, one call at a time: calls in flight together could be
 * applied out of order and leave the page shown over an overlay (or hidden for good).
 */
function flushFrame(view: number) {
  if (inFlight.has(view)) return;
  const want = wants.get(view);
  if (!want) return settle(view);
  const visible = hasArea(want.frame) && gate(view, want);
  const key = stateKey(want.frame, visible);
  if (applied.get(view) === key) return settle(view);
  inFlight.add(view);
  void callDesktop<void>("browser_set_frame", { view, frame: want.frame, visible })
    .catch(() => {})
    .finally(() => {
      inFlight.delete(view);
      applied.set(view, key);
      flushFrame(view);
    });
}

/** Re-evaluates `view` once the current task is done; answers when its native side matches. */
function applyFrame(view: number): Promise<void> {
  const done = new Promise<void>((resolve) => {
    const list = settledWaiters.get(view) ?? [];
    list.push(resolve);
    settledWaiters.set(view, list);
  });
  if (!queued.has(view)) {
    queued.add(view);
    // A layout pass hides then shows (an effect's cleanup, then its next run): only the last counts.
    queueMicrotask(() => {
      queued.delete(view);
      flushFrame(view);
    });
  }
  return done;
}

/** A still frame just taken for `view`, handed to the pane's next still-frame request. */
const offered = new Map<number, { data: string; at: number }>();
const OFFER_MS = 2000;
const pageListeners = new Set<(view: number) => void>();
const pageChanged = (view: number) => pageListeners.forEach((fn) => fn(view));
/** Events after which the page may look different. */
const CHANGES = new Set<BrowserEvent["type"]>(["navigation", "load", "loadFailed", "console", "network", "crashed"]);

/** The page with the keyboard, and what the IDE's page had focused when it went there. */
let keyboard: { view: number; from: Element | null } | null = null;

/** For the still frame (`stillFrame.ts`): how each view shows, and when its page changes. */
export const framePresenter = {
  setGate(next: FrameGate | null) {
    gate = next ?? ((_view, want) => want.visible);
  },
  wanted: (view: number): FrameWant | undefined => wants.get(view),
  views: (): number[] => [...wants.keys()],
  /** The native view is shown now (not only asked to be). */
  shown: (view: number) => {
    const key = applied.get(view);
    return key !== undefined && key !== "hidden";
  },
  apply: applyFrame,
  hasArea,
  /** A still frame of `view` as shown now, not served from the offer. */
  capture: (view: number) => callDesktop<string>("browser_snapshot", { view, forAgent: false }),
  offerStill(view: number, data: string) {
    offered.set(view, { data, at: performance.now() });
  },
  /** Where the IDE's focus was when `view` took the keyboard; undefined when it doesn't have it. */
  keyboard: (view: number): Element | null | undefined => (keyboard?.view === view ? keyboard.from : undefined),
  focus: (view: number) => browserNative.focus(view, true),
  onPageChange(fn: (view: number) => void): () => void {
    pageListeners.add(fn);
    return () => pageListeners.delete(fn);
  },
};

/** Marks the page changed once `call` answers (Claude's and the user's actions in it). */
function changes<T>(view: number, call: Promise<T>): Promise<T> {
  return call.finally(() => pageChanged(view));
}

/** Forgets what the pane wanted of `view`, which is going. */
function letGo(view: number) {
  wants.delete(view);
  applied.delete(view);
  offered.delete(view);
  if (keyboard?.view === view) keyboard = null;
  settle(view);
}

export const browserNative = {
  /** With `resume`, the new view goes on where that sleeping one was, its history included. */
  open: (
    url: string | null,
    color: number[] | null,
    onEvent: (e: BrowserEvent) => void,
    resume: number | null = null,
  ) => {
    let id: number | null = null;
    const events = new Channel<BrowserEvent>((e) => {
      if (e.type === "focus" && id !== null) {
        if (e.focused) keyboard = { view: id, from: document.activeElement };
        else if (keyboard?.view === id) keyboard = null;
      }
      onEvent(e);
      if (id !== null && CHANGES.has(e.type)) pageChanged(id);
    });
    return callDesktop<number>("browser_open", { url, color, resume, events }).then((view) => (id = view));
  },
  close: (view: number) => {
    letGo(view);
    return callDesktop<void>("browser_close", { view });
  },
  /** Ends the view's page to free its memory; `open` can resume it. */
  sleep: (view: number) => {
    letGo(view);
    return callDesktop<void>("browser_sleep", { view });
  },
  setFrame: (view: number, frame: Frame, visible: boolean) => {
    wants.set(view, { frame: { ...frame }, visible });
    return applyFrame(view);
  },
  navigate: (view: number, url: string, wait: boolean) =>
    changes(view, callDesktop<LoadState>("browser_navigate", { view, url, wait })),
  history: (view: number, op: "back" | "forward" | "reload" | "stop") =>
    changes(view, callDesktop<void>("browser_history", { view, op })),
  read: (view: number) => callDesktop<BrowserRead>("browser_read", { view }),
  find: (view: number, query: string) => callDesktop<BrowserRead>("browser_find", { view, query }),
  click: (view: number, reference: string, pill: string, animate: boolean) =>
    changes(view, callDesktop<BrowserAction>("browser_click", { view, reference, pill, animate })),
  type: (view: number, reference: string, text: string, pill: string, animate: boolean) =>
    changes(view, callDesktop<BrowserAction>("browser_type", { view, reference, text, pill, animate })),
  /** The page as a picture; the pane's still frame takes the one just taken for it, if any. */
  snapshot: (view: number, forAgent: boolean) => {
    const still = forAgent ? undefined : offered.get(view);
    if (still) {
      offered.delete(view);
      if (performance.now() - still.at < OFFER_MS) return Promise.resolve(still.data);
    }
    return callDesktop<string>("browser_snapshot", { view, forAgent });
  },
  console: (view: number) => callDesktop<ConsoleEntry[]>("browser_console", { view, limit: null, level: null }),
  network: (view: number) => callDesktop<NetworkEntry[]>("browser_network", { view, limit: null }),
  clearLog: (view: number, kind: "console" | "network" | null = null) =>
    callDesktop<void>("browser_clear_log", { view, kind }),
  networkBody: (view: number, id: number) => callDesktop<NetworkBody>("browser_network_body", { view, id }),
  replay: (view: number, id: number) => callDesktop<number>("browser_replay", { view, id }),
  setDriving: (view: number, driving: boolean) => callDesktop<void>("browser_set_driving", { view, driving }),
  /** Keeps the view on the site of `url` (links elsewhere ask for a new tab); `null` unpins it. */
  setPinned: (view: number, url: string | null) => callDesktop<void>("browser_set_pinned", { view, url }),
  openInspector: (view: number) => callDesktop<void>("browser_open_inspector", { view }),
  focus: (view: number, focused: boolean) => callDesktop<void>("browser_focus", { view, focused }),
  siteData: () => callDesktop<SiteDataRecord[]>("browser_site_data", {}),
  clearSiteData: (names: string[] | null) => callDesktop<void>("browser_clear_site_data", { names }),
  siteAccess: (url: string) => callDesktop<Access>("browser_site_access", { url }),
  allowSite: (site: string, always: boolean) => callDesktop<void>("browser_allow_site", { site, always }),
  forgetSite: (site: string) => callDesktop<void>("browser_forget_site", { site }),
  allowedSites: () => callDesktop<string[]>("browser_allowed_sites", {}),
  setProjectPorts: (ports: number[]) => callDesktop<void>("browser_set_project_ports", { ports }),
  /** `navigate` and `close` take the view it answers. */
  captureOpen: (view: CaptureView) => callDesktop<number>("browser_capture_open", { ...view }),
  /** Answers JSON; what the page objects to is an error in its own words. */
  captureRun: (view: number, call: CaptureCall) => callDesktop<string>("browser_capture_run", { view, call }),
  openInSafari: (url: string) => callDesktop<void>("web_open", { url, browser: "safari" }),
};
