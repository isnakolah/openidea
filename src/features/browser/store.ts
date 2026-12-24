/**
 * The built-in browser's tabs. One editor tab of kind `browser` holds them all: each browser tab
 * owns a native web view once it has been shown (switching tabs only hides it), and the set is
 * the workspace's own (a checkout keeps its tabs, saved as addresses under its folder). Claude
 * works in tabs it opened or was handed; a pinned tab is always the user's.
 */
import { create } from "zustand";
import { agentMayReveal } from "@/platform/agentReveal";
import { tx } from "@/platform/i18n";
import { dispatchForwardedKey } from "@/platform/keymap";
import { openInDefaultBrowser } from "@/platform/openUrl";
import { maybeEditorService, notifyTabTitlesChanged, useWebRunConfigs } from "@/workbench/contributions";
import {
  cssColorToRgb,
  hostLabel,
  isBusy,
  PAGE_CAP,
  pageToRest,
  parseSavedTabs,
  tabAfterClose,
  type ConsoleEntry,
  type LoadReport,
  type NetworkEntry,
  type SavedTabs,
} from "./model";
import { browserNative, framePresenter, type BrowserEvent } from "./native";

export const BROWSER_KIND = "browser";
/** The key of the Browser editor tab: one per window, holding every browser tab of the workspace. */
export const MAIN_TAB = "browser";

const CONSOLE_CAP = 1000;
const NETWORK_CAP = 500;
const RECENT_CAP = 8;
const SAVE_MS = 300;
const STORAGE_PREFIX = "openidea.browserTabs.v1:";

/** Claude using a tab: who, what it does now (`clicking Execute`) and how far along it is (`3/6`). */
export interface AgentUse {
  taskId: string | null;
  title: string;
  doing: string | null;
  step: string | null;
}

/** Claude asks to click and type in one of the user's tabs; until they answer it only reads it. */
export interface TabRequest {
  taskId: string | null;
  /** The chat asking. */
  title: string;
  reason: string;
  answer: (choice: "hand" | "copy" | "decline", reason?: string) => void;
}

export interface BrowserTab {
  key: string;
  /** When it was opened, among this window's tabs. */
  opened: number;
  /** When it was last on screen, on the same clock as every other tab. */
  seen: number;
  view: number | null;
  url: string;
  title: string;
  loading: boolean;
  /** How its last load went; null until one started. */
  load: LoadReport | null;
  /** How much of the page has arrived, 0 to 1. */
  progress: number;
  /** The run configuration being started to serve it. */
  starting: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
  crashed: boolean;
  /** The native browser can't be used here (another platform, or it failed to open). */
  unavailable: string | null;
  console: ConsoleEntry[];
  network: NetworkEntry[];
  /** Kept at the left as an icon, across restarts; never Claude's. */
  pinned: boolean;
  /** Claude opened it, or the user handed it over: Claude may click and type here. */
  claudes: boolean;
  /** One of the user's tabs, handed to Claude: theirs again when Claude is done with it. */
  handed: boolean;
  agent: AgentUse | null;
  /** The user clicked or typed while Claude drove: Claude waits until they hand it back. */
  tookOver: boolean;
  /** The user pinned the tab Claude was using: Claude stopped here and works in another. */
  stoppedByPin: boolean;
  request: TabRequest | null;
  /** The page has the keyboard. */
  focused: boolean;
  /** Its run configuration's app stopped: "App stopped" shows over the page. */
  stopped: boolean;
  /** Index into `PAGE_SIZES`. */
  size: number;
  /** A site Claude asked for, waiting for the user here (no agent panel to ask in). */
  ask: PaneAsk | null;
  /** A saved address not loaded yet: it loads when the tab is first shown. */
  pending: string | null;
  /** Its page ended to free memory: the view it was in, which the next one goes on from. */
  asleep: { view: number } | null;
  /** It slept and was loaded again: said until the user leaves it or goes on to another page. */
  woke: boolean;
  /** The page changed while the user was looking elsewhere. */
  changed: boolean;
  /** What was typed in the address field and not opened, while the tab was at address `at`. */
  draft: { text: string; at: string } | null;
}

export interface PaneAsk {
  site: string;
  reason: string | null;
  answer: (choice: "once" | "always" | "decline", reason?: string) => void;
}

interface BrowserState {
  tabs: Record<string, BrowserTab>;
  /** The row's order: pinned tabs first. */
  order: string[];
  selected: string | null;
  recent: { url: string; title: string }[];
  /** The tab whose page another view shows in place of the Browser tab (`EmbeddedPage`). */
  embedded: string | null;
}

export const useBrowser = create<BrowserState>(() => ({
  tabs: {},
  order: [],
  selected: null,
  recent: [],
  embedded: null,
}));

let nextTab = 1;
/** Counts what `BrowserTab.seen` is told in. */
let clock = 0;

/** Pages kept alive in checkouts the window left, all together. */
const PARKED_PAGES = 6;

interface Parked {
  tabs: Record<string, BrowserTab>;
  order: string[];
  selected: string | null;
}

/** The tabs of the project's other checkouts seen in this window, by root, the one left last at the end. */
const parked = new Map<string, Parked>();

function parkedWith(key: string): Parked | undefined {
  for (const left of parked.values()) if (key in left.tabs) return left;
  return undefined;
}

/** A tab with nothing in it yet. */
export const blankTab = (key: string): BrowserTab => ({
  key,
  opened: 0,
  seen: 0,
  view: null,
  url: "",
  title: "",
  loading: false,
  load: null,
  progress: 0,
  starting: null,
  canGoBack: false,
  canGoForward: false,
  error: null,
  crashed: false,
  unavailable: null,
  console: [],
  network: [],
  pinned: false,
  claudes: false,
  handed: false,
  agent: null,
  tookOver: false,
  stoppedByPin: false,
  request: null,
  focused: false,
  stopped: false,
  size: 0,
  ask: null,
  pending: null,
  asleep: null,
  woke: false,
  changed: false,
  draft: null,
});

/** The tab `key`, or an empty stand-in once it has closed. */
export function tabOf(key: string): BrowserTab {
  return useBrowser.getState().tabs[key] ?? blankTab(key);
}

/** The same, in any checkout seen in this window. */
const anyTab = (key: string): BrowserTab => parkedWith(key)?.tabs[key] ?? tabOf(key);

export const hasTab = (key: string) => key in useBrowser.getState().tabs;
export const selectedKey = () => useBrowser.getState().selected;

/** Changes an open tab; a tab that has closed stays closed. */
export function updateTab(key: string, patch: Partial<BrowserTab> | ((tab: BrowserTab) => Partial<BrowserTab>)) {
  const change = (tab: BrowserTab) => ({ ...tab, ...(typeof patch === "function" ? patch(tab) : patch) });
  const left = parkedWith(key);
  if (left) {
    left.tabs[key] = change(left.tabs[key]!);
    return;
  }
  useBrowser.setState((s) => {
    const tab = s.tabs[key];
    return tab ? { tabs: { ...s.tabs, [key]: change(tab) } } : s;
  });
}

/** The tab's name: the page title, else its host. */
export function tabTitleOf(key: string): string {
  const tab = useBrowser.getState().tabs[key];
  return tab?.title || (tab?.url ? hostLabel(tab.url) : "") || tx("New Tab");
}

export const browserTabCount = () => useBrowser.getState().order.length;
/** Claude is using one of the tabs. */
export const claudeInBrowser = () => Object.values(useBrowser.getState().tabs).some((t) => t.agent !== null);

/** The tabs in the row's order. */
export function orderedTabs(s: BrowserState = useBrowser.getState()): BrowserTab[] {
  return s.order.map((key) => s.tabs[key]).filter((t): t is BrowserTab => !!t);
}

/** Where a new tab starts: the workspace's app when it runs, else the start page. */
export function homeUrl(): string | null {
  return useWebRunConfigs.getState().configs.find((c) => c.running)?.url ?? null;
}

function remember(url: string, title: string) {
  if (!/^https?:/.test(url)) return;
  useBrowser.setState((s) => ({
    recent: [{ url, title }, ...s.recent.filter((r) => r.url !== url)].slice(0, RECENT_CAP),
  }));
}

/** What the tab row and Claude's tools are told about: a tab closing, and Claude losing one to a pin. */
export const tabEvents = {
  closed: new Set<(key: string) => void>(),
  pinnedAway: new Set<(key: string, use: AgentUse | null) => void>(),
};

/** The tab each chat's tools use when they name none (`taskId`, or `""` outside a chat). */
export const claudeTabs = new Map<string, string>();

export interface OpenTab {
  /** Shown as its address until the tab is first shown, then loaded. */
  url?: string | null;
  select?: boolean;
  claudes?: boolean;
  /** Opens next to this tab instead of at the end. */
  after?: string | null;
}

/** Adds a tab to the row; no other tab closes for it (`makeRoom`). */
export function openTab(options: OpenTab = {}): string {
  const select = options.select ?? true;
  const opened = nextTab++;
  const key = `t${opened}`;
  const url = options.url ?? null;
  useBrowser.setState((now) => {
    const at = options.after && !now.tabs[options.after]?.pinned ? now.order.indexOf(options.after) : -1;
    const order = [...now.order];
    order.splice(at < 0 ? order.length : at + 1, 0, key);
    const tab: BrowserTab = {
      ...blankTab(key),
      opened,
      seen: ++clock,
      url: url ?? "",
      pending: url,
      claudes: !!options.claudes,
    };
    return { tabs: { ...now.tabs, [key]: tab }, order, selected: select || !now.selected ? key : now.selected };
  });
  return key;
}

export function selectTab(key: string) {
  if (!hasTab(key)) return;
  useBrowser.setState((s) => ({ selected: key, tabs: { ...s.tabs, [key]: { ...s.tabs[key]!, changed: false } } }));
}

/** Closes a tab and its page. The tab shown next is its right neighbour. */
export function closeTab(key: string) {
  const tab = useBrowser.getState().tabs[key];
  if (!tab) return;
  tab.request?.answer("decline");
  tab.ask?.answer("decline");
  useBrowser.setState((s) => {
    const tabs = { ...s.tabs };
    delete tabs[key];
    return { tabs, order: s.order.filter((k) => k !== key), selected: tabAfterClose(s.order, key, s.selected) };
  });
  for (const [task, at] of claudeTabs) if (at === key) claudeTabs.delete(task);
  tabEvents.closed.forEach((fn) => fn(key));
  closePage(tab);
}

/**
 * Pins a tab (an icon at the left, kept across restarts, on its own site) or unpins it. A pinned
 * tab is the user's: Claude stops using one that gets pinned.
 */
export function setPinned(key: string, pinned: boolean) {
  const tab = useBrowser.getState().tabs[key];
  if (!tab || tab.pinned === pinned) return;
  const use = tab.agent;
  const wasClaudes = tab.claudes;
  if (pinned) tab.request?.answer("decline");
  useBrowser.setState((s) => {
    const rest = s.order.filter((k) => k !== key);
    const pins = rest.filter((k) => s.tabs[k]?.pinned).length;
    const order = [...rest.slice(0, pins), key, ...rest.slice(pins)];
    const next: BrowserTab = pinned
      ? {
          ...tab,
          pinned: true,
          claudes: false,
          handed: false,
          agent: null,
          tookOver: false,
          stoppedByPin: !!use || wasClaudes,
          request: null,
        }
      : { ...tab, pinned: false, stoppedByPin: false };
    return { order, tabs: { ...s.tabs, [key]: next } };
  });
  if (tab.view !== null) {
    void browserNative.setPinned(tab.view, pinned ? tab.url || tab.pending : null).catch(() => {});
    if (pinned && use) void browserNative.setDriving(tab.view, false).catch(() => {});
  }
  if (pinned && (use || wasClaudes)) tabEvents.pinnedAway.forEach((fn) => fn(key, use));
}

/** Ends a tab's page for good, one that sleeps too. */
function closePage(tab: BrowserTab) {
  listening.delete(tab.key);
  const view = tab.view ?? tab.asleep?.view;
  if (view != null) void browserNative.close(view).catch(() => {});
}

const webAddress = (url: string) => (/^https?:/.test(url) ? url : null);

/**
 * `tab` with its page ended to free the memory. The tab keeps its place, address, title and history,
 * and its page loads again when it is next shown; only what the page itself held is gone.
 */
function rested(tab: BrowserTab): BrowserTab {
  const { view } = tab;
  if (view === null) return tab;
  const pending = webAddress(tab.url);
  listening.delete(tab.key);
  void (pending ? browserNative.sleep(view) : browserNative.close(view)).catch(() => {});
  return {
    ...tab,
    view: null,
    loading: false,
    load: null,
    progress: 0,
    canGoBack: false,
    canGoForward: false,
    error: null,
    crashed: false,
    console: [],
    network: [],
    focused: false,
    stopped: false,
    pending,
    asleep: pending ? { view } : null,
    woke: false,
  };
}

/** Before one more page loads: past the cap, one that is out of sight and unused goes to sleep. */
function makeRoom() {
  const { tabs, selected, embedded } = useBrowser.getState();
  const all = Object.values(tabs);
  const loaded = all.filter((t) => t.view !== null || opening.has(t.key)).length;
  if (loaded < PAGE_CAP) return;
  const key = pageToRest(
    all
      .filter((t) => t.view !== null && t.key !== selected && t.key !== embedded && !t.agent && !t.request && !t.ask)
      .map((t) => ({ key: t.key, pinned: t.pinned, done: t.claudes && !t.handed, seen: t.seen })),
  );
  if (key) updateTab(key, rested);
}

/** Whether the user is looking at tab `key` now. */
function onScreen(key: string): boolean {
  return useBrowser.getState().selected === key && document.hasFocus();
}

function onEvent(key: string, e: BrowserEvent) {
  switch (e.type) {
    case "navigation": {
      const before = anyTab(key);
      // A view with no page (its first load failed) has no address: the one asked for stands.
      const url = e.url || before.url;
      const moved = before.title !== e.title || before.url !== url;
      updateTab(key, {
        url,
        title: e.title,
        loading: e.loading,
        canGoBack: e.canGoBack,
        canGoForward: e.canGoForward,
        crashed: false,
        ...(e.loading && url !== before.url ? { error: null, stopped: false } : {}),
        // A page on its way is marked once it is ready.
        ...(moved && !isBusy({ loading: e.loading, load: before.load }) && !onScreen(key) ? { changed: true } : {}),
      });
      if (!e.loading && e.title) remember(url, e.title);
      if (moved) notifyTabTitlesChanged();
      break;
    }
    case "load": {
      const { phase } = e.report;
      const before = anyTab(key).load;
      updateTab(key, {
        load: e.report,
        ...(before && before.startedMs !== e.report.startedMs ? { woke: false } : {}),
        ...(phase === "loading" ? { progress: 0, error: null, stopped: false, starting: null } : {}),
        ...(phase === "ready" && !onScreen(key) ? { changed: true } : {}),
      });
      break;
    }
    case "progress":
      updateTab(key, { progress: e.value });
      break;
    case "loadFailed":
      updateTab(key, { error: e.message, loading: false });
      break;
    case "console":
      updateTab(key, (t) => ({ console: [...t.console, e.entry].slice(-CONSOLE_CAP) }));
      break;
    case "network":
      updateTab(key, (t) => {
        const at = t.network.findIndex((n) => n.id === e.entry.id);
        const network =
          at < 0 ? [...t.network, e.entry].slice(-NETWORK_CAP) : t.network.map((n, i) => (i === at ? e.entry : n));
        return { network };
      });
      break;
    case "userInput": {
      const tab = tabOf(key);
      if (tab.agent) {
        updateTab(key, { tookOver: true });
        if (tab.view !== null) void browserNative.setDriving(tab.view, false).catch(() => {});
      }
      break;
    }
    case "focus":
      updateTab(key, { focused: e.focused });
      break;
    case "shortcut":
      // Keys pressed in the page never reach the IDE's page: the native side forwards the pane's
      // shortcuts, and the keymap runs them as if pressed here.
      dispatchForwardedKey(
        document.activeElement ?? document.body,
        { key: e.key, code: e.code, metaKey: e.meta, shiftKey: e.shift, altKey: e.alt, ctrlKey: e.ctrl },
        true,
      );
      break;
    case "newTab":
      void openFromPage(key, e.url, e.place);
      break;
    case "crashed": {
      // The system ends pages out of sight for their memory: such a one sleeps. One that ends on
      // screen, or again right after it was loaded again, says so.
      const { view, woke } = anyTab(key);
      if (view !== null && !woke && !framePresenter.wanted(view)?.visible) updateTab(key, rested);
      else updateTab(key, { crashed: true, loading: false });
      break;
    }
    case "blocked":
      break;
  }
}

/**
 * The page of tab `from` asked for a new tab (a link opening a window, or a pinned tab's link to
 * another site): it opens beside it, selected unless the user asked for it behind. Opened by
 * Claude's click, it is Claude's tab, and only for a site Claude may open.
 */
async function openFromPage(from: string, url: string, place: "front" | "behind" | "outside") {
  if (place === "outside") return openInDefaultBrowser(url).catch(() => {});
  const source = tabOf(from);
  const byClaude = !!source.agent && !source.tookOver && !source.pinned;
  if (byClaude) {
    const access = await browserNative.siteAccess(url).catch(() => null);
    if (!access || (access.kind !== "free" && access.kind !== "approved")) return;
  }
  if (!hasTab(from)) return;
  const key = openTab({
    url,
    select: place === "front" && (!byClaude || agentMayReveal()),
    claudes: byClaude,
    after: from,
  });
  if (byClaude && source.agent) claudeTabs.set(source.agent.taskId ?? "", key);
  void ensureView(key).catch(() => {});
}

const opening = new Map<string, Promise<number>>();
/** The page each tab listens to: one that was put to sleep still says that it ended. */
const listening = new Map<string, object>();

/** Claude's pointer is drawn natively, in the theme's Claude colour. */
function pointerColor(): number[] | null {
  return cssColorToRgb(getComputedStyle(document.documentElement).getPropertyValue("--agent-claude"));
}

/** The tab's native view, opened on first use: at its saved address, and where it was when it slept. */
export function ensureView(key: string): Promise<number> {
  const tab = tabOf(key);
  if (tab.view !== null) return Promise.resolve(tab.view);
  const already = opening.get(key);
  if (already) return already;
  const { pending: first, asleep } = tab;
  makeRoom();
  const page = {};
  listening.set(key, page);
  // Set before it opens: a quick page is ready before `open` answers, and that must stand.
  updateTab(key, {
    pending: null,
    asleep: null,
    woke: !!asleep,
    loading: !!first,
    ...(first ? { url: first } : {}),
  });
  const open = browserNative
    .open(first, pointerColor(), (e) => listening.get(key) === page && onEvent(key, e), asleep?.view ?? null)
    .then((id) => {
      if (!hasTab(key) && !parkedWith(key)) {
        void browserNative.close(id).catch(() => {});
        throw new Error(tx("This browser tab is closed"));
      }
      updateTab(key, { view: id, unavailable: null, pending: null });
      const now = anyTab(key);
      if (now.pinned) void browserNative.setPinned(id, now.url).catch(() => {});
      return id;
    })
    .catch((error: unknown) => {
      updateTab(key, { loading: false, unavailable: error instanceof Error ? error.message : String(error) });
      throw error;
    })
    .finally(() => opening.delete(key));
  opening.set(key, open);
  return open;
}

const browserInput = () => ({ kind: BROWSER_KIND, key: MAIN_TAB, data: { key: MAIN_TAB } });

/** Shows the Browser editor tab, with a first tab when it has none. */
export async function showBrowser(focus: boolean): Promise<void> {
  if (!useBrowser.getState().order.length) openTab({ url: homeUrl() });
  await maybeEditorService()?.openInput(browserInput(), { focus });
}

/** Shows browser tab `key` in the editor. */
export async function showTab(key: string, focus: boolean): Promise<void> {
  selectTab(key);
  await showBrowser(focus);
}

/** The Browser editor tab closed: every page sleeps, and loads again when its tab is next shown. */
export function closeBrowser() {
  const s = useBrowser.getState();
  const tabs: Record<string, BrowserTab> = {};
  for (const tab of Object.values(s.tabs)) {
    tab.request?.answer("decline");
    tab.ask?.answer("decline");
    tabs[tab.key] = rested(waiting(tab));
    tabEvents.closed.forEach((fn) => fn(tab.key));
  }
  claudeTabs.clear();
  useBrowser.setState({ tabs });
}

// --- The workspace's tabs, saved as addresses. ---

let workspace: string | null = null;
/** The project `workspace` is a checkout of. */
let project: string | null = null;
let saved = "";
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function snapshot(s: BrowserState): SavedTabs {
  const tabs = orderedTabs(s);
  return {
    tabs: tabs.map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, claudes: t.claudes && !t.handed })),
    selected: Math.max(
      0,
      tabs.findIndex((t) => t.key === s.selected),
    ),
    recent: s.recent,
  };
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (workspace === null) return;
  const text = JSON.stringify(snapshot(useBrowser.getState()));
  if (text === saved) return;
  saved = text;
  try {
    localStorage.setItem(STORAGE_PREFIX + workspace, text);
  } catch {
    // Storage is full or unavailable: the tabs last for this run only.
  }
}

/** The tab as it waits in a checkout the window left: its page lives on, and it is nobody's meanwhile. */
const waiting = (tab: BrowserTab): BrowserTab => ({
  ...tab,
  claudes: tab.claudes && !tab.handed,
  handed: false,
  agent: null,
  tookOver: false,
  stoppedByPin: false,
  request: null,
  ask: null,
  focused: false,
  // One whose page was still opening starts again from its address.
  pending: tab.view === null ? webAddress(tab.url) : tab.pending,
});

/** Past `keep` of them, the pages of the checkouts left longest ago go to sleep. */
function trimParked(keep: number) {
  let live = 0;
  for (const left of [...parked.values()].reverse())
    for (const tab of Object.values(left.tabs).sort((a, b) => b.seen - a.seen))
      if (tab.view !== null && ++live > keep) left.tabs[tab.key] = rested(tab);
}

/**
 * Makes `root`'s tabs the window's (a checkout keeps its own). Another checkout of the same project
 * (`identity`) keeps the pages of the one left alive for coming back; leaving the project closes
 * them. A workspace not seen in this run gets its saved tabs, as addresses that load when first shown.
 */
export function loadWorkspaceTabs(root: string | null, identity: string | null = null) {
  if (root === workspace) return;
  save();
  const stays = workspace !== null && identity !== null && identity === project;
  const { tabs: left, order: leftOrder, selected: leftSelected } = useBrowser.getState();
  const resting: Record<string, BrowserTab> = {};
  for (const tab of Object.values(left)) {
    tab.request?.answer("decline");
    tab.ask?.answer("decline");
    tabEvents.closed.forEach((fn) => fn(tab.key));
    if (stays) {
      if (tab.agent && tab.view !== null) void browserNative.setDriving(tab.view, false).catch(() => {});
      resting[tab.key] = waiting(tab);
    } else closePage(tab);
  }
  if (stays) parked.set(workspace!, { tabs: resting, order: leftOrder, selected: leftSelected });
  claudeTabs.clear();
  workspace = root;
  project = identity;
  const back = root === null || !stays ? undefined : parked.get(root);
  if (back) parked.delete(root!);
  if (stays) trimParked(PARKED_PAGES);
  else {
    for (const other of parked.values()) Object.values(other.tabs).forEach(closePage);
    parked.clear();
  }
  let stored: string | null = null;
  try {
    stored = root === null ? null : localStorage.getItem(STORAGE_PREFIX + root);
  } catch {
    stored = null;
  }
  const data = parseSavedTabs(stored);
  saved = stored ?? "";
  if (back) {
    useBrowser.setState({ ...back, recent: data?.recent ?? [] });
    return;
  }
  const tabs: Record<string, BrowserTab> = {};
  const order: string[] = [];
  for (const entry of data?.tabs ?? []) {
    const opened = nextTab++;
    const key = `t${opened}`;
    order.push(key);
    tabs[key] = {
      ...blankTab(key),
      opened,
      url: entry.url,
      title: entry.title,
      pinned: entry.pinned,
      claudes: entry.claudes,
      pending: webAddress(entry.url),
    };
  }
  useBrowser.setState({ tabs, order, selected: order[data?.selected ?? 0] ?? null, recent: data?.recent ?? [] });
}

useBrowser.subscribe((s, prev) => {
  // Who leaves a page has seen it, and what it said of having slept.
  for (const [key, now] of [
    [prev.selected, s.selected],
    [prev.embedded, s.embedded],
  ])
    if (key != null && key !== now) updateTab(key, { seen: ++clock, woke: false });
  if (s.order.length !== prev.order.length || claudeInBrowser() !== Object.values(prev.tabs).some((t) => t.agent))
    notifyTabTitlesChanged();
  if (workspace !== null && !saveTimer) saveTimer = setTimeout(save, SAVE_MS);
});
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", save);
  // Back at the window: what changed in the tab on screen has been seen.
  window.addEventListener("focus", () => {
    const key = useBrowser.getState().selected;
    if (key && tabOf(key).changed) updateTab(key, { changed: false });
  });
}
