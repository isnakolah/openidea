/**
 * The Console and Network tool windows' state: which browser page each shows, the selected
 * request, the list filter and the details tab. What linkers answered lives in `links.ts`.
 */
import { create } from "zustand";
import type { NetworkEntry } from "../model";
import { MAIN_TAB, tabOf, useBrowser, type BrowserTab } from "../store";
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

/** The browser tabs in the order they were opened, the project's own first. */
export function pageKeys(tabs: Record<string, BrowserTab>): string[] {
  return Object.keys(tabs).sort((a, b) => (a === MAIN_TAB ? -1 : b === MAIN_TAB ? 1 : a.localeCompare(b)));
}

/** The browser tab a tool window shows: its chosen one while open, else the first. */
export function usePage(which: "network" | "console"): string | null {
  const chosen = useNetworkUi((s) => (which === "network" ? s.networkPage : s.consolePage));
  const keys = useBrowser((s) => pageKeys(s.tabs).join("\n"));
  const list = keys ? keys.split("\n") : [];
  if (chosen && list.includes(chosen)) return chosen;
  return list[0] ?? null;
}

export function currentPage(which: "network" | "console"): string | null {
  const s = useNetworkUi.getState();
  const chosen = which === "network" ? s.networkPage : s.consolePage;
  const list = pageKeys(useBrowser.getState().tabs);
  return chosen && list.includes(chosen) ? chosen : (list[0] ?? null);
}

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
