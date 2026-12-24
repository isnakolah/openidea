/** Form or Source: what a flow, an endpoint or a `.http` file opens in, as the person left it. */
import { create } from "zustand";

export type View = "form" | "source";

/** By file path, or by route for an endpoint; the one chosen last comes last. */
const VIEWS = "openidea.api.views.v1";
/** One choice for every tab, with a third view of both: `form`, `split` or `source`. */
const BEFORE = "openidea.api.requestView.v1";
const MOST = 300;

/** A view as stored or asked for; null for anything that isn't one, `split` included. */
export const viewOf = (value: unknown): View | null => (value === "form" || value === "source" ? value : null);

const stored = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

function readViews(): [string, View][] {
  try {
    const all: unknown = JSON.parse(stored(VIEWS) ?? "[]");
    if (!Array.isArray(all)) return [];
    return all.flatMap((pair: unknown): [string, View][] => {
      if (!Array.isArray(pair)) return [];
      const [key, view] = pair as unknown[];
      const known = viewOf(view);
      return typeof key === "string" && known ? [[key, known]] : [];
    });
  } catch {
    return [];
  }
}

/** The view `key` opens in. Text the form can't read is shown as it is, whatever was chosen before. */
export function openingView(key: string, readable = true): View {
  if (!readable) return "source";
  return readViews().find(([k]) => k === key)?.[1] ?? viewOf(stored(BEFORE)) ?? "form";
}

export function keepView(key: string, view: View): void {
  try {
    const others = readViews().filter(([k]) => k !== key);
    globalThis.localStorage?.setItem(VIEWS, JSON.stringify([...others, [key, view]].slice(-MOST)));
  } catch {
    /* storage unavailable */
  }
}

// ---------------------------------------------------------------------------
// Which tabs show the form now: the code breadcrumbs belong to the source.

const useShownForms = create<{ tabs: ReadonlySet<string> }>(() => ({ tabs: new Set() }));

export function setFormShown(tabId: string, shown: boolean): void {
  useShownForms.setState((s) => {
    if (s.tabs.has(tabId) === shown) return s;
    const tabs = new Set(s.tabs);
    if (shown) tabs.add(tabId);
    else tabs.delete(tabId);
    return { tabs };
  });
}
export const useFormShown = (tabId: string): boolean => useShownForms((s) => s.tabs.has(tabId));
