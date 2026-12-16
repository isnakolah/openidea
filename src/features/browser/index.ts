/**
 * The built-in browser: one editor tab holding the workspace's browser tabs, with the project's
 * own cookies and storage,
 * the page's console and requests linked to the code that served them, and Claude's browser
 * tools (it reads pages as elements and clicks and types by ref, with its pointer on screen; any
 * click or key of the user takes over). macOS only: the page is a native WKWebView.
 */
import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Badge, lazyComponent } from "@/ui";
import {
  maybeAgentsService,
  maybeEditorService,
  notifications,
  publishBrowserActivity,
  registerEditorKind,
  registerOverlay,
  registerStatusItem,
  registerToolWindow,
  useWebRunConfigs,
  type EditorInput,
  provideBrowserTraffic,
} from "@/workbench/contributions";
import { release, releaseAll, runAgentTool, runOpened, type AgentRef } from "./agentTools";
import { addressToUrl, chatActivity, projectPorts, tabToClose } from "./model";
import { CONSOLE_TOOL_WINDOW, NETWORK_TOOL_WINDOW, networkActions } from "./network/actions";
import { NetworkTraceStatus } from "./network/TraceStatus";
import { traffic } from "./network/traffic";
import { browserNative } from "./native";
import { clearAllSiteData, SiteDataDialog, useSiteDataDialog } from "./SiteDataDialog";
import {
  BrowserAccessStatus,
  BrowserLocationStatus,
  BrowserProfileStatus,
  BrowserTabsStatus,
  useActiveBrowser,
} from "./StatusItems";
import {
  BROWSER_KIND,
  browserTabCount,
  claudeInBrowser,
  closeBrowser,
  closeTab,
  ensureView,
  hasTab,
  homeUrl,
  loadWorkspaceTabs,
  MAIN_TAB,
  openTab,
  orderedTabs,
  selectedKey,
  selectTab,
  setPinned,
  showBrowser,
  showTab,
  tabOf,
  updateTab,
  useBrowser,
} from "./store";

interface OpenUrlArg {
  url?: string;
  /** `false` opens a new tab; otherwise a tab of the user's is reused (the one on screen first). */
  reuse?: boolean;
  /** Load again even when the tab shows this URL (Run again). */
  reload?: boolean;
  focus?: boolean;
  source?: "user" | "run" | "agent";
  runConfigId?: string;
  /** A particular browser tab. */
  tab?: string;
}

/** The tab an action is about: the one it names, else the selected one. */
const tabArg = (arg: unknown): string | null => {
  const named = (arg as { tab?: string } | undefined)?.tab;
  return named && hasTab(named) ? named : selectedKey();
};

/** Puts the caret in the shown browser tab's address field. */
function focusAddress() {
  requestAnimationFrame(() => {
    const field = [...document.querySelectorAll<HTMLInputElement>("[data-browser-address]")].find(
      (el) => el.offsetParent !== null,
    );
    field?.focus();
    field?.select();
  });
}

const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

/**
 * The tab of the user's that a link, a run configuration or Open URL… loads in: one already at
 * this address, else the tab on screen when it is theirs (a pinned tab only for its own site),
 * else a new one. Claude's tabs are never taken.
 */
function reusableTab(url: string): string | null {
  const tabs = orderedTabs();
  const free = (t: (typeof tabs)[number]) => !t.claudes && (!t.pinned || sameOrigin(t.url || t.pending || "", url));
  const exact = tabs.find((t) => t.url === url && free(t));
  if (exact) return exact.key;
  const shown = tabs.find((t) => t.key === selectedKey());
  return shown && free(shown) ? shown.key : null;
}

async function openUrl(arg: unknown) {
  const a: OpenUrlArg = typeof arg === "string" ? { url: arg } : ((arg as OpenUrlArg | undefined) ?? {});
  if (!a.url) {
    // Open URL…: the address field of the selected tab.
    await showBrowser(true);
    focusAddress();
    return;
  }
  const url = addressToUrl(a.url);
  if (!url) throw new Error(tx`"${a.url}" is not a web address`);
  const named = a.tab && hasTab(a.tab) ? a.tab : null;
  const key = named ?? (a.reuse === false ? null : reusableTab(url)) ?? openTab();
  await showTab(key, a.focus ?? true);
  const view = await ensureView(key);
  if (a.source === "run") runOpened(a.runConfigId);
  const tab = tabOf(key);
  updateTab(key, { stopped: false, error: null });
  if (tab.url === url && !tab.loading && !a.reload) return;
  await browserNative.navigate(view, url, false);
}

/** New Tab: the workspace's app when it runs, else the start page with the caret in the address. */
async function newTab() {
  const home = homeUrl();
  const key = openTab({ url: home });
  await showTab(key, true);
  if (!home) focusAddress();
}

/** Whether the Browser editor tab is pinned (then it stays open with a start page instead of closing). */
function browserPinned(): boolean {
  const tabs = maybeEditorService()?.openTabs?.() ?? [];
  return !!tabs.find((t) => t.input.kind === BROWSER_KIND && t.input.key === MAIN_TAB)?.pinned;
}

/**
 * Close Tab. From the keyboard (no tab named) a pinned tab is skipped for the next one. Closing
 * the last tab closes the Browser editor tab, unless that is pinned: then the start page shows.
 */
async function closeBrowserTab(arg: unknown) {
  const named = (arg as { tab?: string } | undefined)?.tab;
  const tabs = orderedTabs();
  const key = named && hasTab(named) ? named : tabToClose(tabs, selectedKey());
  if (key === null || tabOf(key).pinned) return;
  if (tabs.length > 1) {
    void release(key);
    closeTab(key);
    return;
  }
  if (browserPinned()) {
    void release(key);
    closeTab(key);
    openTab();
    return;
  }
  // The pages go with the editor tab (`onClose`); the tab just closed is not kept as an address.
  const closed = await maybeEditorService()?.closeInput?.(MAIN_TAB);
  if (closed === false) return;
  void release(key);
  closeTab(key);
}

function closeOtherTabs(arg: unknown) {
  const keep = tabArg(arg);
  if (keep === null) return;
  for (const tab of orderedTabs()) {
    if (tab.key === keep || tab.pinned) continue;
    void release(tab.key);
    closeTab(tab.key);
  }
  selectTab(keep);
}

function cycleTab(step: 1 | -1) {
  const { order, selected } = useBrowser.getState();
  if (order.length < 2 || selected === null) return;
  const next = order[(order.indexOf(selected) + step + order.length) % order.length];
  if (next) selectTab(next);
}

function duplicateTab(arg: unknown) {
  const key = tabArg(arg);
  if (key === null) return;
  const url = tabOf(key).url;
  const copy = openTab({ url: /^https?:/.test(url) ? url : null, after: key });
  void showTab(copy, true);
}

function reload(arg: unknown) {
  const key = tabArg(arg);
  const view = key === null ? null : tabOf(key).view;
  if (view !== null) void browserNative.history(view, "reload");
}

function takeOver(arg: unknown) {
  const key = tabArg(arg);
  if (key === null) return;
  const tab = tabOf(key);
  if (!tab.agent || tab.tookOver) return;
  updateTab(key, { tookOver: true });
  if (tab.view !== null) void browserNative.setDriving(tab.view, false).catch(() => {});
}

/** Hand back after taking over; while Claude asks for the tab, the same key hands it over. */
function handBack(arg: unknown) {
  const key = tabArg(arg);
  if (key === null) return;
  const tab = tabOf(key);
  if (tab.request) return tab.request.answer("hand");
  if (!tab.tookOver) return;
  updateTab(key, { tookOver: false });
  if (tab.view !== null && tab.agent) void browserNative.setDriving(tab.view, true).catch(() => {});
  // Claude was told to wait until the user hands the tab back: tell it to go on.
  const taskId = tab.agent?.taskId;
  if (taskId) void maybeAgentsService()?.sendToTask(taskId, tx("I've handed the browser back to you. Carry on."));
}

function answerRequest(arg: unknown) {
  const a = arg as { tab?: string; choice?: "hand" | "copy" | "decline"; reason?: string } | undefined;
  const key = tabArg(arg);
  if (key === null || !a?.choice) return;
  tabOf(key).request?.answer(a.choice, a.reason);
}

async function openInspector(arg: unknown) {
  const key = tabArg(arg);
  const view = key === null ? null : tabOf(key).view;
  if (view === null) return;
  try {
    await browserNative.openInspector(view);
  } catch (error) {
    notifications().notify({
      level: "info",
      title: tx("Couldn't open Web Inspector"),
      body: error instanceof Error ? error.message : String(error),
    });
  }
}

/** The page's origin stopped serving (its run configuration stopped): "App stopped" over it. */
function appStopped(arg: unknown) {
  const origin = (arg as { origin?: string } | undefined)?.origin;
  if (!origin) return;
  for (const tab of Object.values(useBrowser.getState().tabs)) {
    if (tab.url && tab.view !== null && sameOrigin(tab.url, origin)) updateTab(tab.key, { stopped: true });
  }
}

function publishContexts() {
  const key = useActiveBrowser.getState().key;
  const tab = key ? useBrowser.getState().tabs[key] : undefined;
  setContext("browserActive", key !== null);
  setContext("browserDriving", !!tab?.agent && !tab.tookOver);
  setContext("browserPaused", (!!tab?.agent && !!tab.tookOver) || !!tab?.request);
}

export function activate() {
  const disposers: Array<() => void> = [];
  provideBrowserTraffic(traffic);
  disposers.push(() => provideBrowserTraffic(undefined));
  disposers.push(
    registerEditorKind({
      kind: BROWSER_KIND,
      component: lazyComponent(() => import("./BrowserEditor").then((m) => m.BrowserEditor)),
      // One tab per window holds every page: "Browser · 4 tabs".
      title: () => tx("Browser"),
      detail: () => {
        const count = browserTabCount();
        return count === 1 ? tx("1 tab") : count > 1 ? tx`${count} tabs` : undefined;
      },
      icon: () => "web",
      trailing: () =>
        claudeInBrowser()
          ? createElement(Badge, { dot: true, tone: "claude", tooltip: true, children: tx("Claude is using a tab") })
          : null,
      keepAlive: true,
      singleton: true,
      // Reopens with the project, pinned or not as it was left.
      restorable: true,
      pinnedByDefault: true,
      unpinToEnd: true,
      pinToggle: {
        pin: {
          label: "Pin the Browser tab",
          tooltip: "Pin: keep the Browser first and open across Close All and restarts",
        },
        unpin: {
          label: "Unpin the Browser tab",
          tooltip: "Pinned: stays first, survives Close Others and Close All, reopens with the project. Click to unpin",
        },
      },
      onClose: () => {
        releaseAll();
        closeBrowser();
      },
    }),
    registerOverlay({ id: "browser.siteData", component: SiteDataDialog }),
    // Like Run and Debug: listed under the stripe's "…" until first opened; one header tab per page.
    registerToolWindow({
      id: NETWORK_TOOL_WINDOW,
      title: "Network",
      icon: "toolwindow-browser-network",
      anchor: "bottom",
      stripe: "onUse",
      sessionContent: true,
      order: 8,
      component: lazyComponent(() => import("./network/NetworkView").then((m) => m.NetworkView)),
      headerContent: lazyComponent(() => import("./network/NetworkView").then((m) => m.NetworkTabs)),
      headerActions: lazyComponent(() => import("./network/NetworkView").then((m) => m.NetworkHeaderActions)),
    }),
    registerToolWindow({
      id: CONSOLE_TOOL_WINDOW,
      title: "Console",
      icon: "toolwindow-browser-console",
      anchor: "bottom",
      stripe: "onUse",
      sessionContent: true,
      order: 8.5,
      component: lazyComponent(() => import("./console/ConsoleView").then((m) => m.ConsoleView)),
      headerContent: lazyComponent(() => import("./console/ConsoleView").then((m) => m.ConsoleTabs)),
      headerActions: lazyComponent(() => import("./console/ConsoleView").then((m) => m.ConsoleHeaderActions)),
    }),
    registerStatusItem({
      id: "browser.location",
      align: "left",
      priority: 5,
      component: BrowserLocationStatus,
      title: "Browser Location",
    }),
    registerStatusItem({
      id: "browser.tabs",
      align: "right",
      priority: 39,
      component: BrowserTabsStatus,
      title: "Browser Tabs",
    }),
    registerStatusItem({
      id: "browser.profile",
      align: "right",
      priority: 40,
      component: BrowserProfileStatus,
      title: "Browser Profile",
    }),
    registerStatusItem({
      id: "browser.networkTrace",
      align: "left",
      priority: 6,
      component: NetworkTraceStatus,
      title: "Network Request Trace",
    }),
    registerStatusItem({
      id: "browser.access",
      align: "right",
      priority: 41,
      component: BrowserAccessStatus,
      title: "Browser Access",
    }),
  );

  disposers.push(registerActions(networkActions()));
  disposers.push(
    registerActions([
      {
        id: "browser.openUrl",
        title: "Open URL…",
        category: "Browser",
        description: "Open a web page in the built-in browser, with this project's cookies and storage",
        icon: "web",
        when: "projectOpen",
        keyWhen: "browserFocus",
        keywords: ["browser", "url", "address", "web", "localhost"],
        run: ({ arg }) => openUrl(arg),
      },
      {
        id: "browser.takeOver",
        title: "Take Over from Claude",
        category: "Browser",
        description: "Stop Claude using the browser so you can click and type in the page",
        when: "browserDriving",
        keyWhen: "browserFocus",
        run: ({ arg }) => takeOver(arg),
      },
      {
        id: "browser.newTab",
        title: "New Tab",
        category: "Browser",
        description: "Open a browser tab in this workspace: its app when it runs, else the start page",
        icon: "plus",
        when: "projectOpen",
        keyWhen: "browserFocus",
        keywords: ["browser", "tab", "new"],
        run: () => newTab(),
      },
      {
        id: "browser.closeTab",
        title: "Close Tab",
        category: "Browser",
        description: "Close the selected browser tab; a pinned tab is skipped, and the last one closes the Browser",
        icon: "close",
        when: "browserActive",
        keyWhen: "browserFocus",
        run: ({ arg }) => closeBrowserTab(arg),
      },
      {
        id: "browser.closeOtherTabs",
        title: "Close Other Tabs",
        category: "Browser",
        description: "Close every browser tab but this one and the pinned ones",
        when: "browserActive",
        run: ({ arg }) => closeOtherTabs(arg),
      },
      {
        id: "browser.nextTab",
        title: "Next Tab",
        category: "Browser",
        description: "Show the next browser tab of this workspace",
        when: "browserActive",
        keyWhen: "browserFocus",
        run: () => cycleTab(1),
      },
      {
        id: "browser.previousTab",
        title: "Previous Tab",
        category: "Browser",
        description: "Show the previous browser tab of this workspace",
        when: "browserActive",
        keyWhen: "browserFocus",
        run: () => cycleTab(-1),
      },
      {
        id: "browser.togglePin",
        title: "Pin or Unpin Tab",
        category: "Browser",
        description:
          "Keep the browser tab at the left as an icon, across restarts; Claude never clicks or types in a pinned tab",
        icon: "pin",
        when: "browserActive",
        run: ({ arg }) => {
          const key = tabArg(arg);
          if (key !== null) setPinned(key, !tabOf(key).pinned);
        },
      },
      {
        id: "browser.duplicateTab",
        title: "Duplicate Tab",
        category: "Browser",
        description: "Open the browser tab's address in a new tab next to it",
        when: "browserActive",
        run: ({ arg }) => duplicateTab(arg),
      },
      {
        id: "browser.reload",
        title: "Reload",
        category: "Browser",
        description: "Load the page of the selected browser tab again",
        icon: "refresh",
        when: "browserActive",
        keyWhen: "browserFocus",
        run: ({ arg }) => reload(arg),
      },
      {
        // The tab row and the tab menus: `{ tab }`.
        id: "browser.selectTab",
        title: "Show Browser Tab",
        category: "Browser",
        hidden: true,
        run: ({ arg }) => {
          const key = tabArg(arg);
          if (key !== null) selectTab(key);
        },
      },
      {
        // Claude asks for one of the user's tabs: `{ tab, choice }` from the tab's row.
        id: "browser.answerRequest",
        title: "Answer Claude's Request for a Tab",
        category: "Browser",
        hidden: true,
        run: ({ arg }) => answerRequest(arg),
      },
      {
        id: "browser.handBack",
        title: "Hand Back to Claude",
        category: "Browser",
        description: "Let Claude use the browser again after you took over",
        icon: "agent-claude",
        when: "browserPaused",
        keyWhen: "browserFocus",
        run: ({ arg }) => handBack(arg),
      },
      {
        id: "browser.openInspector",
        title: "Open Web Inspector",
        category: "Browser",
        description: "Inspect the page in the browser tab with Safari's Web Inspector",
        icon: "web-inspector",
        when: "browserActive",
        keyWhen: "browserFocus",
        run: ({ arg }) => openInspector(arg),
      },
      {
        id: "browser.clearSiteData",
        title: "Clear Site Data…",
        category: "Browser",
        description: "Remove the cookies, storage and caches of every site in this project's browser",
        icon: "cookie",
        when: "projectOpen",
        run: () => clearAllSiteData().then(() => undefined),
      },
      {
        id: "browser.showSiteData",
        title: "Site Data",
        category: "Browser",
        description: "What each site keeps in this project's browser, and clear it",
        icon: "cookie",
        when: "projectOpen",
        run: () => useSiteDataDialog.setState({ open: true }),
      },
      {
        // `{ origin }` from the run feature when its app stops.
        id: "browser.appStopped",
        title: "Show App Stopped",
        category: "Browser",
        hidden: true,
        run: ({ arg }) => appStopped(arg),
      },
      {
        // The agent trail's Browser rows: Claude's tab of the browser.
        id: "browser.focus",
        title: "Show Browser",
        category: "Browser",
        hidden: true,
        when: "projectOpen",
        run: () => {
          // The tab Claude is working in, when it has one.
          const claudes = orderedTabs().find((t) => t.agent);
          return claudes ? showTab(claudes.key, true) : showBrowser(true);
        },
      },
      {
        // Claude's browser tools (`McpUiRequest::Browser`): `{ tool, args, agent, onResult }`.
        id: "browser.mcpTool",
        title: "Run Browser Tool",
        category: "Browser",
        hidden: true,
        run: async ({ arg }) => {
          const a = arg as {
            tool: string;
            args: Record<string, unknown>;
            agent: AgentRef | null;
            onResult: (value: unknown) => void;
          };
          a.onResult(await runAgentTool(a.tool, a.args ?? {}, a.agent));
        },
      },
    ]),
  );

  // The project's localhost (where its run configurations serve) opens for Claude without asking.
  let ports = "";
  const syncPorts = () => {
    const next = projectPorts(useWebRunConfigs.getState().configs.map((c) => c.url));
    if (next.join() === ports) return;
    ports = next.join();
    void browserNative.setProjectPorts(next).catch(() => {});
  };
  syncPorts();
  disposers.push(useWebRunConfigs.subscribe(syncPorts));

  // Each checkout keeps its own tabs: they follow the folder this window shows.
  const syncWorkspace = () => loadWorkspaceTabs(useProject.getState().project?.root ?? null);
  syncWorkspace();
  disposers.push(useProject.subscribe(syncWorkspace));

  const editors = maybeEditorService();
  let browserShown = false;
  const syncActive = () => {
    useActiveBrowser.setState({ key: browserShown ? useBrowser.getState().selected : null });
  };
  const onActive = (input: EditorInput | null) => {
    browserShown = input?.kind === BROWSER_KIND;
    syncActive();
  };
  onActive(editors?.activeInput?.() ?? null);
  const offActive = editors?.onActiveInputChange?.(onActive);
  if (offActive) disposers.push(offActive);
  disposers.push(useBrowser.subscribe((s, prev) => s.selected !== prev.selected && syncActive()));
  disposers.push(useActiveBrowser.subscribe(publishContexts), useBrowser.subscribe(publishContexts));
  publishContexts();

  // What each chat does here, for Sessions in every window of the project.
  const said = new Map<string, string>();
  let published = "";
  const publishActivity = () => {
    const activity = chatActivity(orderedTabs(), said);
    const now = JSON.stringify([...activity]);
    if (now === published) return;
    published = now;
    publishBrowserActivity(activity);
  };
  disposers.push(useBrowser.subscribe(publishActivity), () => publishBrowserActivity(new Map()));
  publishActivity();

  return () => disposers.reverse().forEach((d) => d());
}
