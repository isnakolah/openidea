/**
 * The desktop commands of the built-in browser (`src-tauri/src/commands/browser.rs`). They are
 * called by name until `pnpm gen:bindings` adds them to the generated bindings.
 */
import { Channel } from "@tauri-apps/api/core";
import { callDesktop } from "@/platform/ipc";
import type { Access, ConsoleEntry, LoadState, NetworkEntry } from "./model";

export type BrowserEvent =
  | { type: "navigation"; url: string; title: string; canGoBack: boolean; canGoForward: boolean; loading: boolean }
  | { type: "loadFailed"; url: string; message: string }
  | { type: "console"; entry: ConsoleEntry }
  | { type: "network"; entry: NetworkEntry }
  | { type: "userInput" }
  | { type: "shortcut"; key: string; code: string; meta: boolean; shift: boolean; alt: boolean; ctrl: boolean }
  | { type: "focus"; focused: boolean }
  | { type: "blocked"; url: string; site: string }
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
  zoom: number;
}

export const browserNative = {
  open: (url: string | null, color: number[] | null, onEvent: (e: BrowserEvent) => void) =>
    callDesktop<number>("browser_open", { url, color, events: new Channel<BrowserEvent>(onEvent) }),
  close: (view: number) => callDesktop<void>("browser_close", { view }),
  setFrame: (view: number, frame: Frame, visible: boolean) =>
    callDesktop<void>("browser_set_frame", { view, frame, visible }),
  navigate: (view: number, url: string, wait: boolean) =>
    callDesktop<LoadState>("browser_navigate", { view, url, wait }),
  history: (view: number, op: "back" | "forward" | "reload" | "stop") =>
    callDesktop<void>("browser_history", { view, op }),
  read: (view: number) => callDesktop<BrowserRead>("browser_read", { view }),
  find: (view: number, query: string) => callDesktop<BrowserRead>("browser_find", { view, query }),
  click: (view: number, reference: string, pill: string, animate: boolean) =>
    callDesktop<BrowserAction>("browser_click", { view, reference, pill, animate }),
  type: (view: number, reference: string, text: string, pill: string, animate: boolean) =>
    callDesktop<BrowserAction>("browser_type", { view, reference, text, pill, animate }),
  snapshot: (view: number, forAgent: boolean) => callDesktop<string>("browser_snapshot", { view, forAgent }),
  console: (view: number) => callDesktop<ConsoleEntry[]>("browser_console", { view, limit: null, level: null }),
  network: (view: number) => callDesktop<NetworkEntry[]>("browser_network", { view, limit: null }),
  clearLog: (view: number) => callDesktop<void>("browser_clear_log", { view }),
  setDriving: (view: number, driving: boolean) => callDesktop<void>("browser_set_driving", { view, driving }),
  openInspector: (view: number) => callDesktop<void>("browser_open_inspector", { view }),
  focus: (view: number, focused: boolean) => callDesktop<void>("browser_focus", { view, focused }),
  siteData: () => callDesktop<SiteDataRecord[]>("browser_site_data", {}),
  clearSiteData: (names: string[] | null) => callDesktop<void>("browser_clear_site_data", { names }),
  siteAccess: (url: string) => callDesktop<Access>("browser_site_access", { url }),
  allowSite: (site: string, always: boolean) => callDesktop<void>("browser_allow_site", { site, always }),
  forgetSite: (site: string) => callDesktop<void>("browser_forget_site", { site }),
  allowedSites: () => callDesktop<string[]>("browser_allowed_sites", {}),
  setProjectPorts: (ports: number[]) => callDesktop<void>("browser_set_project_ports", { ports }),
  openInSafari: (url: string) => callDesktop<void>("web_open", { url, browser: "safari" }),
};
