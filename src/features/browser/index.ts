/**
 * The built-in browser: web pages in editor tabs, with the project's own cookies and storage,
 * the page's console and requests linked to the code that served them, and Claude's browser
 * tools (it reads pages as elements and clicks and types by ref, with its pointer on screen; any
 * click or key of the user takes over). macOS only: the page is a native WKWebView.
 */
import { registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { lazyComponent } from "@/ui";
import {
  maybeAgentsService,
  maybeEditorService,
  notifications,
  registerEditorKind,
  registerOverlay,
  registerStatusItem,
  registerToolWindow,
  useWebRunConfigs,
  type EditorInput,
} from "@/workbench/contributions";
import { release, runAgentTool, runOpened, type AgentRef } from "./agentTools";
import { addressToUrl, projectPorts } from "./model";
import { CONSOLE_TOOL_WINDOW, NETWORK_TOOL_WINDOW, networkActions } from "./network/actions";
import { NetworkTraceStatus } from "./network/TraceStatus";
import { browserNative } from "./native";
import { clearAllSiteData, SiteDataDialog, useSiteDataDialog } from "./SiteDataDialog";
import { BrowserAccessStatus, BrowserLocationStatus, BrowserProfileStatus, useActiveBrowser } from "./StatusItems";
import {
  BROWSER_KIND,
  disposeTab,
  ensureView,
  MAIN_TAB,
  newTabKey,
  showTab,
  tabOf,
  tabTitleOf,
  updateTab,
  useBrowser,
} from "./store";

interface OpenUrlArg {
  url?: string;
  /** Use the project's browser tab (default), or open another. */
  reuse?: boolean;
  /** Load again even when the tab shows this URL (Run again). */
  reload?: boolean;
  focus?: boolean;
  source?: "user" | "run" | "agent";
  runConfigId?: string;
  /** A particular browser tab. */
  tab?: string;
}

const keyOfInput = (input: EditorInput) => (input.data as { key?: string } | undefined)?.key ?? input.key;
const tabArg = (arg: unknown) =>
  (arg as { tab?: string } | undefined)?.tab ?? useActiveBrowser.getState().key ?? MAIN_TAB;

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

async function openUrl(arg: unknown) {
  const a: OpenUrlArg = typeof arg === "string" ? { url: arg } : ((arg as OpenUrlArg | undefined) ?? {});
  if (!a.url) {
    // Open URL…: the address field of the browser tab on screen, or of the project's.
    await showTab(useActiveBrowser.getState().key ?? MAIN_TAB, true);
    focusAddress();
    return;
  }
  const url = addressToUrl(a.url);
  if (!url) throw new Error(tx`"${a.url}" is not a web address`);
  const key = a.tab ?? (a.reuse === false ? newTabKey() : MAIN_TAB);
  await showTab(key, a.focus ?? true);
  const view = await ensureView(key);
  if (a.source === "run") runOpened(a.runConfigId);
  const tab = tabOf(key);
  updateTab(key, { stopped: false, error: null });
  if (tab.url === url && !a.reload) return;
  await browserNative.navigate(view, url, false);
}

function takeOver(arg: unknown) {
  const key = tabArg(arg);
  const tab = tabOf(key);
  if (!tab.agent || tab.tookOver) return;
  updateTab(key, { tookOver: true });
  if (tab.view !== null) void browserNative.setDriving(tab.view, false).catch(() => {});
}

function handBack(arg: unknown) {
  const key = tabArg(arg);
  const tab = tabOf(key);
  if (!tab.tookOver) return;
  updateTab(key, { tookOver: false });
  if (tab.view !== null && tab.agent) void browserNative.setDriving(tab.view, true).catch(() => {});
  // Claude was told to wait until the user hands the browser back: tell it to go on.
  const taskId = tab.agent?.taskId;
  if (taskId) void maybeAgentsService()?.sendToTask(taskId, tx("I've handed the browser back to you. Carry on."));
}

async function openInspector(arg: unknown) {
  const view = tabOf(tabArg(arg)).view;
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
    try {
      if (tab.url && new URL(tab.url).origin === new URL(origin).origin) updateTab(tab.key, { stopped: true });
    } catch {
      // Not a URL: nothing to match.
    }
  }
}

function publishContexts() {
  const key = useActiveBrowser.getState().key;
  const tab = key ? useBrowser.getState().tabs[key] : useBrowser.getState().tabs[MAIN_TAB];
  setContext("browserActive", key !== null);
  setContext("browserDriving", !!tab?.agent && !tab.tookOver);
  setContext("browserPaused", !!tab?.tookOver);
}

export function activate() {
  const disposers: Array<() => void> = [];
  disposers.push(
    registerEditorKind({
      kind: BROWSER_KIND,
      component: lazyComponent(() => import("./BrowserEditor").then((m) => m.BrowserEditor)),
      title: (input) => tabTitleOf(keyOfInput(input)),
      icon: () => "web",
      keepAlive: true,
      singleton: true,
      onClose: (input) => {
        const key = keyOfInput(input);
        if (key === MAIN_TAB) void release();
        disposeTab(key);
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
        // The agent trail's Browser rows: the project's browser tab.
        id: "browser.focus",
        title: "Show Browser",
        category: "Browser",
        hidden: true,
        when: "projectOpen",
        run: () => showTab(MAIN_TAB, true),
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

  const editors = maybeEditorService();
  const onActive = (input: EditorInput | null) => {
    useActiveBrowser.setState({ key: input?.kind === BROWSER_KIND ? keyOfInput(input) : null });
  };
  onActive(editors?.activeInput?.() ?? null);
  const offActive = editors?.onActiveInputChange?.(onActive);
  if (offActive) disposers.push(offActive);
  disposers.push(useActiveBrowser.subscribe(publishContexts), useBrowser.subscribe(publishContexts));
  publishContexts();

  return () => disposers.reverse().forEach((d) => d());
}
