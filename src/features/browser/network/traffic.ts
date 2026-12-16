/** The pages' requests for other features (`BrowserTraffic`): recording an API flow. */
import type { BrowserTraffic } from "@/workbench/contributions";
import { tabOf, useBrowser } from "../store";
import { bodyOf } from "./links";

export const traffic: BrowserTraffic = {
  since: (ms) =>
    Object.entries(useBrowser.getState().tabs)
      .flatMap(([tab, t]) =>
        t.network
          .filter((e) => (e.startedMs ?? 0) >= ms && e.status !== null)
          .map((e) => ({ tab, id: e.id, method: e.method, url: e.url, status: e.status, startedMs: e.startedMs ?? 0 })),
      )
      .toSorted((a, b) => a.startedMs - b.startedMs),
  onChange: (changed) =>
    useBrowser.subscribe((s, prev) => {
      if (Object.keys(s.tabs).some((k) => s.tabs[k]!.network !== prev.tabs[k]?.network)) changed();
    }),
  bodies: async ({ tab, id }) => {
    const t = tabOf(tab);
    const entry = t.network.find((e) => e.id === id);
    if (!entry || t.view === null) return null;
    const body = await bodyOf(t.view, entry);
    return body && { sent: body.payload, received: body.response };
  },
};
