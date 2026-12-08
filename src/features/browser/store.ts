/**
 * The built-in browser's tabs: each editor tab of kind `browser` owns one native web view for as
 * long as the tab is open (switching tabs only hides it). Claude uses the project's main tab.
 */
import { create } from "zustand";
import { dispatchForwardedKey } from "@/platform/keymap";
import { tx } from "@/platform/i18n";
import { maybeEditorService, notifyTabTitlesChanged } from "@/workbench/contributions";
import { cssColorToRgb, hostLabel, type ConsoleEntry, type NetworkEntry } from "./model";
import { browserNative, type BrowserEvent } from "./native";

export const BROWSER_KIND = "browser";
/** The project's browser tab: links, run configurations and Claude reuse it. */
export const MAIN_TAB = "browser";

const CONSOLE_CAP = 1000;
const NETWORK_CAP = 500;
const RECENT_CAP = 8;

/** Claude using a tab: who, and what it does now (`clicking Execute`). */
export interface AgentUse {
  taskId: string | null;
  title: string;
  doing: string | null;
}

export interface BrowserTab {
  key: string;
  view: number | null;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
  crashed: boolean;
  /** The native browser can't be used here (another platform, or it failed to open). */
  unavailable: string | null;
  console: ConsoleEntry[];
  network: NetworkEntry[];
  agent: AgentUse | null;
  /** The user clicked or typed while Claude drove: Claude waits until they hand it back. */
  tookOver: boolean;
  /** The page has the keyboard. */
  focused: boolean;
  /** Its run configuration's app stopped: "App stopped" shows over the page. */
  stopped: boolean;
  /** Index into `PAGE_SIZES`. */
  size: number;
  /** A site Claude asked for, waiting for the user here (no agent panel to ask in). */
  ask: PaneAsk | null;
}

export interface PaneAsk {
  site: string;
  reason: string | null;
  answer: (choice: "once" | "always" | "decline", reason?: string) => void;
}

interface BrowserState {
  tabs: Record<string, BrowserTab>;
  recent: { url: string; title: string }[];
}

export const useBrowser = create<BrowserState>(() => ({ tabs: {}, recent: [] }));

const blank = (key: string): BrowserTab => ({
  key,
  view: null,
  url: "",
  title: "",
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
  crashed: false,
  unavailable: null,
  console: [],
  network: [],
  agent: null,
  tookOver: false,
  focused: false,
  stopped: false,
  size: 0,
  ask: null,
});

export function tabOf(key: string): BrowserTab {
  return useBrowser.getState().tabs[key] ?? blank(key);
}

export function updateTab(key: string, patch: Partial<BrowserTab> | ((tab: BrowserTab) => Partial<BrowserTab>)) {
  useBrowser.setState((s) => {
    const tab = s.tabs[key] ?? blank(key);
    const next = { ...tab, ...(typeof patch === "function" ? patch(tab) : patch) };
    return { tabs: { ...s.tabs, [key]: next } };
  });
}

/** The tab's name: the page title, else its host. */
export function tabTitleOf(key: string): string {
  const tab = useBrowser.getState().tabs[key];
  return tab?.title || (tab?.url ? hostLabel(tab.url) : "") || tx("Browser");
}

const listeners = new Map<string, Set<(e: BrowserEvent) => void>>();

/** Calls `fn` with the native events of tab `key` (Claude's tools wait on navigations). */
export function onTabEvent(key: string, fn: (e: BrowserEvent) => void): () => void {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(fn);
  return () => set.delete(fn);
}

function remember(url: string, title: string) {
  if (!/^https?:/.test(url)) return;
  useBrowser.setState((s) => ({
    recent: [{ url, title }, ...s.recent.filter((r) => r.url !== url)].slice(0, RECENT_CAP),
  }));
}

function onEvent(key: string, e: BrowserEvent) {
  switch (e.type) {
    case "navigation": {
      const before = tabOf(key);
      updateTab(key, {
        url: e.url,
        title: e.title,
        loading: e.loading,
        canGoBack: e.canGoBack,
        canGoForward: e.canGoForward,
        crashed: false,
        ...(e.loading && e.url !== before.url ? { error: null, stopped: false } : {}),
      });
      if (!e.loading && e.title) remember(e.url, e.title);
      if (before.title !== e.title || before.url !== e.url) notifyTabTitlesChanged();
      break;
    }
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
    case "crashed":
      updateTab(key, { crashed: true, loading: false });
      break;
    case "blocked":
      break;
  }
  listeners.get(key)?.forEach((fn) => fn(e));
}

const opening = new Map<string, Promise<number>>();

/** Claude's pointer is drawn natively, in the theme's Claude colour. */
function pointerColor(): number[] | null {
  return cssColorToRgb(getComputedStyle(document.documentElement).getPropertyValue("--agent-claude"));
}

/** The tab's native view, opened on first use. */
export function ensureView(key: string, url: string | null = null): Promise<number> {
  const view = tabOf(key).view;
  if (view !== null) return Promise.resolve(view);
  const pending = opening.get(key);
  if (pending) return pending;
  const open = browserNative
    .open(url, pointerColor(), (e) => onEvent(key, e))
    .then((id) => {
      updateTab(key, { view: id, unavailable: null, url: url ?? tabOf(key).url, loading: !!url });
      return id;
    })
    .catch((error: unknown) => {
      updateTab(key, { unavailable: error instanceof Error ? error.message : String(error) });
      throw error;
    })
    .finally(() => opening.delete(key));
  opening.set(key, open);
  return open;
}

/** The tab closed: its page goes with it. */
export function disposeTab(key: string) {
  const view = tabOf(key).view;
  listeners.delete(key);
  useBrowser.setState((s) => {
    const tabs = { ...s.tabs };
    delete tabs[key];
    return { tabs };
  });
  if (view !== null) void browserNative.close(view).catch(() => {});
}

/** Shows tab `key` in the editor (opening it when needed). */
export async function showTab(key: string, focus: boolean): Promise<void> {
  updateTab(key, {});
  await maybeEditorService()?.openInput({ kind: BROWSER_KIND, key, data: { key } }, { focus });
}

let nextTab = 1;
export const newTabKey = () => `${MAIN_TAB}:${nextTab++}`;
