/**
 * The Console and Network tool windows' state: which browser page each shows, the selected
 * request, the list filter and the details tab. What linkers answered lives in `links.ts`.
 */
import { create } from "zustand";
import type { NetworkEntry } from "../model";
import { tabOf, useBrowser, type BrowserTab } from "../store";
import type { ListFilter } from "./model";

export type DetailTab = "overview" | "headers" | "payload" | "response" | `log:${number}` | "sql" | "decoded";

interface NetworkUi {
  /** The browser tab each tool window shows (its header tab). */
  networkPage: string | null;
  consolePage: string | null;
  /** The selected request of each browser tab. */
  selected: Record<string, number | null>;
  detailTab: DetailTab;
  filter: ListFilter;
  consoleLevel: "all" | "warn" | "error";
}

export const useNetworkUi = create<NetworkUi>(() => ({
  networkPage: null,
  consolePage: null,
  selected: {},
  detailTab: "overview",
  filter: { query: "", kind: "all", hideTelemetry: false },
  consoleLevel: "all",
}));

/** The browser tabs, in the tab row's order. */
export function pageKeys(tabs: Record<string, BrowserTab>, order: readonly string[]): string[] {
  return order.filter((key) => key in tabs);
}

/** The browser tab a tool window shows: its chosen one, else the selected tab (the windows follow it). */
export function usePage(which: "network" | "console"): string | null {
  const chosen = useNetworkUi((s) => (which === "network" ? s.networkPage : s.consolePage));
  const keys = useBrowser((s) => pageKeys(s.tabs, s.order).join("\n"));
  const selected = useBrowser((s) => s.selected);
  const list = keys ? keys.split("\n") : [];
  if (chosen && list.includes(chosen)) return chosen;
  return selected && list.includes(selected) ? selected : (list[0] ?? null);
}

export function currentPage(which: "network" | "console"): string | null {
  const s = useNetworkUi.getState();
  const chosen = which === "network" ? s.networkPage : s.consolePage;
  const browser = useBrowser.getState();
  const list = pageKeys(browser.tabs, browser.order);
  if (chosen && list.includes(chosen)) return chosen;
  return browser.selected && list.includes(browser.selected) ? browser.selected : (list[0] ?? null);
}

// Console and Network follow the selected tab: choosing another tab in the row shows its page there.
useBrowser.subscribe((s, prev) => {
  if (s.selected === prev.selected) return;
  const ui = useNetworkUi.getState();
  if (ui.networkPage !== null || ui.consolePage !== null)
    useNetworkUi.setState({ networkPage: null, consolePage: null });
});

export function selectRequest(tab: string, id: number | null) {
  useNetworkUi.setState((s) => ({ selected: { ...s.selected, [tab]: id } }));
}

/** The request an action acts on: `{ tab, id }` from a menu, else the Network window's selection. */
export function requestOf(arg: unknown): { tab: string; entry: NetworkEntry } | null {
  const a = arg as { tab?: unknown; id?: unknown } | undefined;
  const tab = typeof a?.tab === "string" ? a.tab : currentPage("network");
  if (!tab) return null;
  const id = typeof a?.id === "number" ? a.id : useNetworkUi.getState().selected[tab];
  const entry = tabOf(tab).network.find((e) => e.id === id);
  return entry ? { tab, entry } : null;
}
