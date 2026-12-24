/** The browser's tabs as pages other views show (`workbench/contributions/browserPages.ts`). */
import { lazyComponent } from "@/ui";
import type { BrowserPagesService, EmbeddedPageState } from "@/workbench/contributions";
import { addressToUrl, displayUrl, isBusy, sameOrigin, testClock } from "./model";
import { browserNative } from "./native";
import {
  browserTabCount,
  claudeTabs,
  ensureView,
  hasTab,
  openTab,
  orderedTabs,
  showTab,
  tabOf,
  updateTab,
  useBrowser,
  type BrowserTab,
} from "./store";

const EmbeddedPage = lazyComponent(() => import("./EmbeddedPage").then((m) => m.EmbeddedPage));

/** By tab: a tab that did not change keeps its answer. */
const states = new WeakMap<BrowserTab, EmbeddedPageState>();

function stateOf(tab: BrowserTab): EmbeddedPageState {
  const known = states.get(tab);
  if (known) return known;
  const state: EmbeddedPageState = {
    address: displayUrl(tab.url),
    url: tab.url,
    loading: isBusy(tab),
    canGoBack: tab.canGoBack,
    canGoForward: tab.canGoForward,
    unavailable: tab.unavailable,
    errors: tab.console.filter((e) => e.level === "error").length,
    requests: tab.network.length,
    refused: tab.network.flatMap((n) => (n.status !== null && n.status >= 400 ? [n.status] : [])),
    testClock: testClock(tab.network),
    session: tab.agent?.taskId ?? null,
    doing: tab.agent?.doing ?? null,
    tookOver: tab.tookOver,
    focused: tab.focused,
  };
  states.set(tab, state);
  return state;
}

/** The pane's own actions act on the selected tab or the one they are given. */
interface TabActions {
  takeOver: (arg: { tab: string }) => void;
  handBack: (arg: { tab: string }) => void;
  openInspector: (arg: { tab: string }) => Promise<void>;
}

export function createPages({ takeOver, handBack, openInspector }: TabActions): BrowserPagesService {
  return {
    pageOf: (session) => {
      const key = claudeTabs.get(session);
      return key && hasTab(key) ? key : null;
    },
    open: (url, except = []) =>
      orderedTabs().find((t) => !t.pinned && !t.claudes && !!t.url && sameOrigin(t.url, url) && !except.includes(t.key))
        ?.key ?? openTab({ url, select: false }),
    count: browserTabCount,
    get: (page) => (hasTab(page) ? stateOf(tabOf(page)) : null),
    subscribe: (listener) => useBrowser.subscribe(listener),
    snapshot: () => useBrowser.getState(),
    navigate: (page, address) => {
      const url = addressToUrl(address);
      if (!url || !hasTab(page)) return false;
      updateTab(page, { stopped: false, error: null });
      void ensureView(page)
        .then((view) => browserNative.navigate(view, url, false))
        .catch(() => {});
      return true;
    },
    history: (page, op) => {
      const { view } = tabOf(page);
      if (view !== null) void browserNative.history(view, op).catch(() => {});
    },
    drive: (page, who) => (who === "person" ? takeOver({ tab: page }) : handBack({ tab: page })),
    show: (page) => showTab(page, true),
    inspect: (page) => void openInspector({ tab: page }),
    Page: EmbeddedPage,
  };
}
