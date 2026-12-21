/**
 * Claude's browser tools (`browser_navigate`, `browser_read`, `browser_tabs`…). Each chat works in
 * tabs of its own: its first page opens one, and the tools that name no tab use the chat's current
 * tab. Claude may read any tab but clicks and types only in its own, or in one the user handed
 * over; a pinned tab is always the user's. Each tool answers Claude with text (or, for a
 * screenshot, JSON with the image). Sites outside the project's localhost ask the user first, in
 * the agent's panel; the project's run configuration starts when Claude opens its app and it
 * isn't running.
 */
import { executeAction } from "@/platform/actions";
import { agentMayReveal } from "@/platform/agentReveal";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { askInAgentPanel, useWebRunConfigs, type WebRunConfig } from "@/workbench/contributions";
import {
  addressToUrl,
  configFor,
  consoleResult,
  declinedMessage,
  hostLabel,
  isLoopback,
  loadResult,
  networkResult,
  stepOf,
  tabsResult,
  type LoadReport,
} from "./model";
import { browserNative } from "./native";
import {
  claudeTabs,
  closeTab,
  ensureView,
  hasTab,
  openTab,
  orderedTabs,
  selectedKey,
  showBrowser,
  showTab,
  tabEvents,
  tabOf,
  updateTab,
  useBrowser,
  type AgentUse,
  type BrowserTab,
} from "./store";

export interface AgentRef {
  taskId: string;
  title: string;
  provider: string;
  branch: string | null;
}

/** How long Claude keeps a tab after its last call in it: then the chip goes, and a handed tab is the user's again. */
const IDLE_MS = 60_000;
/** How long an app Claude started gets to answer. */
const APP_START_MS = 180_000;
/** After a click: how long its page gets to start loading, and then to be ready. */
const CLICK_SETTLE_MS = 150;
const CLICK_LOAD_MS = 15_000;
const NO_PAGE = "You have no tab open in the browser: open a page with browser_navigate first.";
const TOOK_OVER =
  "Paused, you took over. The user took over this tab; wait until they hand it back before using it again.";
const PINNED_AWAY = "Stopped: you pinned my tab. Opening a new one";

const taskOf = (agent: AgentRef | null) => agent?.taskId ?? "";

/** Each tab Claude uses, until it has been idle in it for a while. */
const idle = new Map<string, ReturnType<typeof setTimeout>>();
/** Tabs the user took whose chat was told to wait: it is told when they give one back. */
const toldToWait = new Set<string>();
/** What a chat is told with its next answer (its tab was pinned away from it). */
const notices = new Map<string, string>();

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Whether the user is working in the browser pane: a tab Claude opens then stays behind theirs. */
function userInBrowser(): boolean {
  const key = selectedKey();
  if (key === null) return false;
  const tab = tabOf(key);
  if (!tab.url) return false;
  return tab.focused || !!document.activeElement?.closest("[data-browser-pane]");
}

/** Whether Claude may click and type in `tab`: one it opened or was handed, never a pinned one. */
const mayDrive = (tab: BrowserTab) => tab.claudes && !tab.pinned;

function notYours(tab: BrowserTab): string {
  return tab.pinned
    ? `Tab ${tab.key} is pinned: pinned tabs are the user's, and you never click or type in one. Work in your own tab (browser_tab_new).`
    : `Tab ${tab.key} is the user's: you can read it, but not click or type in it. Work in your own tab (browser_tab_new), or ask for this one with browser_tab_request and say why you need it.`;
}

/** The tab a call is about: the one it names, else the chat's current tab. */
function targetOf(args: Record<string, unknown>, agent: AgentRef | null): string | null {
  const named = typeof args.tab === "string" ? args.tab.trim() : "";
  if (named) {
    if (!hasTab(named)) throw new Error(`There is no tab ${named}: list the tabs with browser_tabs.`);
    return named;
  }
  const current = claudeTabs.get(taskOf(agent));
  return current && hasTab(current) ? current : null;
}

/** Brings the browser to the front for Claude's call, unless Follow decides what shows. */
async function reveal(): Promise<void> {
  if (agentMayReveal()) await showBrowser(false);
}

/** The user has the tab: Claude waits for it. */
function waitForUser(key: string): string {
  toldToWait.add(key);
  return TOOK_OVER;
}

/** A new tab of Claude's, the chat's current one. It shows unless the user is working in theirs. */
function openClaudeTab(agent: AgentRef | null, url: string | null = null): string {
  const key = openTab({
    url,
    claudes: true,
    select: agentMayReveal() && !userInBrowser(),
  });
  claudeTabs.set(taskOf(agent), key);
  return key;
}

/** Claude has the tab: its chip shows, and the user's first click or key in the page takes over. */
async function claim(key: string, agent: AgentRef | null, doing: string | null, step: unknown): Promise<number> {
  const view = await ensureView(key);
  const use: AgentUse = {
    taskId: agent?.taskId ?? null,
    title: agent?.title ?? "",
    doing,
    step: stepOf(step) ?? tabOf(key).agent?.step ?? null,
  };
  updateTab(key, { agent: use });
  // Claude is at work again: the tab it was stopped in no longer says so.
  for (const tab of orderedTabs()) if (tab.stoppedByPin) updateTab(tab.key, { stoppedByPin: false });
  if (!tabOf(key).tookOver) await browserNative.setDriving(view, true);
  keepFor(key);
  return view;
}

/** Claude keeps the tab until it has been idle in it; one the user took stays as it is. */
function keepFor(key: string) {
  clearTimeout(idle.get(key));
  idle.set(
    key,
    setTimeout(() => {
      if (!tabOf(key).tookOver) void release(key);
    }, IDLE_MS),
  );
}

/** The user gave the tab back. Answers whether its chat was told to wait, and so waits for word. */
export function givenBack(key: string): boolean {
  if (tabOf(key).agent) keepFor(key);
  return toldToWait.delete(key);
}

/** Claude is done with a tab (idle, or its task ended): a tab the user handed over is theirs again. */
export async function release(key: string): Promise<void> {
  clearTimeout(idle.get(key));
  idle.delete(key);
  toldToWait.delete(key);
  if (!hasTab(key)) return;
  const tab = tabOf(key);
  updateTab(key, { agent: null, tookOver: false, ...(tab.handed ? { claudes: false, handed: false } : {}) });
  if (tab.handed) for (const [task, at] of claudeTabs) if (at === key) claudeTabs.delete(task);
  if (tab.view !== null) await browserNative.setDriving(tab.view, false).catch(() => {});
}

function doneDoing(key: string) {
  updateTab(key, (t) => (t.agent ? { agent: { ...t.agent, doing: null } } : {}));
}

tabEvents.closed.add((key) => {
  clearTimeout(idle.get(key));
  idle.delete(key);
  toldToWait.delete(key);
});

// The user pinned a tab Claude was using: it is theirs now, and Claude goes on in a tab of its own
// at the same address. Claude learns of it with its next answer.
tabEvents.pinnedAway.add((key, use) => {
  clearTimeout(idle.get(key));
  idle.delete(key);
  toldToWait.delete(key);
  const tasks = new Set<string>(use ? [use.taskId ?? ""] : []);
  for (const [task, at] of claudeTabs) if (at === key) tasks.add(task);
  const url = tabOf(key).url;
  for (const task of tasks) {
    const next = openTab({ url: /^https?:/.test(url) ? url : null, claudes: true, select: false, after: key });
    claudeTabs.set(task, next);
    if (use && (use.taskId ?? "") === task) updateTab(next, { agent: { ...use, doing: tx(PINNED_AWAY) } });
    notices.set(
      task,
      `${PINNED_AWAY}. The user pinned tab ${key}, so it is theirs now; your current tab is ${next}, at the same address. Read it again before you go on.`,
    );
    void ensureView(next).catch(() => {});
  }
});

const runOpens = new Map<string, () => void>();

/** The run feature opened its app's URL (the app answers): a navigation waiting on it goes on. Answers whether one was. */
export function runOpened(configId: string | undefined): boolean {
  const resume = configId ? runOpens.get(configId) : undefined;
  if (!configId || !resume) return false;
  runOpens.delete(configId);
  resume();
  return true;
}

function startApp(configId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      runOpens.delete(configId);
      resolve(false);
    }, APP_START_MS);
    runOpens.set(configId, () => {
      clearTimeout(timer);
      resolve(true);
    });
    void executeAction("run.runAndOpen", configId);
  });
}

/** Whether something already answers at one of `urls`: the app may run outside the IDE, from a terminal. */
async function answers(urls: readonly string[]): Promise<boolean> {
  const probes = [...new Set(urls)].map((url) =>
    // Not a local address, or the project isn't trusted: only the IDE's own runs count.
    call(commands.runProbeUrl(url)).catch(() => false),
  );
  return (await Promise.all(probes)).some(Boolean);
}

type AppStart = "running" | "started" | "timedOut";

/** Each configuration's check-and-start in flight: concurrent navigations share it. */
const appStarts = new Map<string, Promise<AppStart>>();

/**
 * Makes sure the app of `config` answers at `url`: it runs already (an IDE run session, live or
 * starting, or anything listening on its port), or its configuration starts it, once.
 */
function ensureApp(config: WebRunConfig, url: string, starting: () => void): Promise<AppStart> {
  const pending = appStarts.get(config.id);
  if (pending) return pending;
  const run = (async (): Promise<AppStart> => {
    if (config.running || (await answers([url, config.url]))) return "running";
    starting();
    return (await startApp(config.id)) ? "started" : "timedOut";
  })().finally(() => appStarts.delete(config.id));
  appStarts.set(config.id, run);
  return run;
}

type Choice = { choice: "once" | "always" } | { choice: "decline"; reason?: string };

/** Asks the user whether Claude may open `site`: in the agent's panel, else in the browser pane. */
function askSite(site: string, reason: string | null, agent: AgentRef | null): Promise<Choice> {
  return new Promise((resolve) => {
    if (agent?.taskId) {
      const withdraw = askInAgentPanel({
        id: `browser-site:${agent.taskId}:${site}`,
        taskId: agent.taskId,
        title: tx`Open ${site} in the browser?`,
        detail: reason ?? undefined,
        options: [
          { id: "once", label: tx("Allow once") },
          { id: "always", label: tx`Always allow ${site} in this project` },
          { id: "decline", label: tx("Don't allow, tell Claude why…"), reason: tx("Why not? Claude reads this") },
        ],
        answer: (id, why) => {
          withdraw();
          resolve(id === "decline" ? { choice: "decline", reason: why } : { choice: id as "once" | "always" });
        },
      });
      return;
    }
    // No panel to ask in: the question shows over the tab on screen.
    void showBrowser(false).then(() => {
      const key = selectedKey();
      if (key === null) return resolve({ choice: "decline" });
      updateTab(key, {
        ask: {
          site,
          reason,
          answer: (choice, why) => {
            updateTab(key, { ask: null });
            resolve(choice === "decline" ? { choice, reason: why } : { choice });
          },
        },
      });
    });
  });
}

/** Opens `url` in the tab the call names, in the chat's own current tab, or in a new tab of Claude's. */
async function navigate(args: Record<string, unknown>, agent: AgentRef | null, fresh = false): Promise<string> {
  const url = addressToUrl(String(args.url ?? ""));
  if (!url) throw new Error(`"${String(args.url ?? "")}" is not a web address.`);
  let key = fresh ? null : targetOf(args, agent);
  if (key !== null && !mayDrive(tabOf(key))) {
    // A tab named outright is refused; the chat's current tab being the user's just means a new one.
    if (typeof args.tab === "string" && args.tab.trim()) return notYours(tabOf(key));
    key = null;
  }
  if (key !== null && tabOf(key).tookOver) return waitForUser(key);
  const access = await browserNative.siteAccess(url);
  if (access.kind === "refused") throw new Error(access.reason);
  if (access.kind === "needsApproval") {
    const answer = await askSite(access.site, typeof args.reason === "string" ? args.reason : null, agent);
    if (answer.choice === "decline") return declinedMessage(access.site, answer.reason);
    await browserNative.allowSite(access.site, answer.choice === "always");
  }
  let started = "";
  const config = configFor(useWebRunConfigs.getState().configs, url);
  const use = (doing: string): AgentUse => ({
    taskId: agent?.taskId ?? null,
    title: agent?.title ?? "",
    doing,
    step: stepOf(args.step),
  });
  if (config) {
    const app = await ensureApp(config, url, () => {
      if (key !== null) updateTab(key, { agent: use(tx`starting ${config.name}`) });
    });
    if (app === "timedOut")
      return `Started ${config.name}, but its app didn't answer at ${config.url} within 3 minutes: check the Run tool window.`;
    if (app === "started") started = `Started ${config.name}. `;
  }
  // The tab may have closed, or been pinned, while the user or the app was waited for.
  if (key !== null && (!hasTab(key) || !mayDrive(tabOf(key)))) key = null;
  // Another call of this chat may have opened its tab meanwhile: they share it.
  const current = fresh ? undefined : claudeTabs.get(taskOf(agent));
  if (key === null && current && hasTab(current) && mayDrive(tabOf(current))) key = current;
  const opened = key === null;
  if (key === null) key = openClaudeTab(agent);
  await reveal();
  const view = await claim(key, agent, tx`opening ${hostLabel(url)}`, args.step);
  const state = await browserNative.navigate(view, url, true);
  doneDoing(key);
  const tab = tabOf(key);
  const where = opened ? ` in a new tab (${key})` : "";
  switch (state.kind) {
    case "loaded":
    case "slow":
      return `${started}Opened ${pageName(tab, url)}${where}: ${reportOf(key, state.report)}\nRead it with browser_read.`;
    case "loading":
      return `${started}${url} hasn't answered yet${where}. Look again with browser_read in a while.`;
    case "replaced":
      return `${started}Another page was opened in tab ${key} before ${url} was ready. It is at ${tab.url} now.`;
    case "stopped":
      return state.byUser
        ? `${started}Stopped: the user stopped ${url} before it was ready${where}. Don't open it again unless they ask.`
        : `${started}${url} didn't open as a page${where}: its load was cancelled, as a download's is.`;
    case "failed":
      // A local app no configuration is known to serve: the IDE runs it, not a shell.
      if (!config && isLoopback(url))
        return `Could not open ${url}: ${state.message} If it is this project's app, start it with execute_run_configuration (get_run_configurations lists them) and call browser_navigate again.`;
      return `${started}Could not open ${url}: ${state.message}`;
    case "blocked":
      return `The page went on to ${state.site}, which the user hasn't allowed in this project. Call browser_navigate with that address to ask them.`;
  }
}

const pageName = (tab: BrowserTab, url = "") => `${tab.url || url}${tab.title ? ` (“${tab.title}”)` : ""}`;

/** What `report` says of the page in tab `key`, with the errors it logged since. */
function reportOf(key: string, report: LoadReport): string {
  const errors = tabOf(key).console.filter((e) => e.level === "error" && e.timeMs >= report.startedMs).length;
  return loadResult(report, errors, Date.now());
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once `done` holds for the tabs, or after `ms`. */
function tabsUntil(done: () => boolean, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (done()) return resolve();
    const end = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(end, ms);
    const off = useBrowser.subscribe(() => done() && end());
  });
}

/** The page Claude's click went to, once it is ready; empty when it stayed on its page. */
async function pageAfterClick(clicked: string, before: LoadReport | null, agent: AgentRef | null): Promise<string> {
  await pause(CLICK_SETTLE_MS);
  // A link that opens a window: its tab is the chat's current one now.
  const current = claudeTabs.get(taskOf(agent));
  const opened = !!current && current !== clicked && tabOf(current).opened > tabOf(clicked).opened;
  const key = opened ? current : clicked;
  const loads = () => {
    const { load } = tabOf(key);
    return load && (opened || load.startedMs !== before?.startedMs) ? load : null;
  };
  if (!opened && !loads()) return "";
  await tabsUntil(() => !hasTab(key) || (loads()?.phase ?? "loading") !== "loading", CLICK_LOAD_MS);
  if (!hasTab(key)) return "";
  const what = opened ? `It opened tab ${key}, your current tab now` : "It opened";
  const page = `${what}${opened ? ":" : ""} ${pageName(tabOf(key))}`;
  const load = loads();
  if (load?.phase === "ready" || load?.phase === "slow") return `\n${page}: ${reportOf(key, load)}`;
  if (load?.phase === "failed") return `\n${page}, which didn't load: ${tabOf(key).error ?? "no answer"}`;
  return load?.phase === "stopped" ? "" : `\n${page}, which is still loading.`;
}

async function act(tool: "click" | "type", args: Record<string, unknown>, agent: AgentRef | null): Promise<string> {
  const key = targetOf(args, agent);
  if (key === null) throw new Error(NO_PAGE);
  const tab = tabOf(key);
  if (!mayDrive(tab)) return notYours(tab);
  if (tab.tookOver) return waitForUser(key);
  const reference = String(args.ref ?? "");
  const element = typeof args.element === "string" && args.element.trim() ? args.element.trim() : null;
  const doing =
    tool === "click"
      ? element
        ? tx`clicking ${element}`
        : tx("clicking")
      : element
        ? tx`typing into ${element}`
        : tx("typing");
  const view = await claim(key, agent, doing, args.step);
  const pill = tx`Claude · ${doing}`;
  const animate = !reducedMotion();
  const before = tabOf(key).load;
  const result =
    tool === "click"
      ? await browserNative.click(view, reference, pill, animate)
      : await browserNative.type(view, reference, String(args.text ?? ""), pill, animate);
  doneDoing(key);
  if (result.tookOver) {
    updateTab(key, { tookOver: true });
    return waitForUser(key);
  }
  return tool === "click" && result.ok
    ? `${result.message}${await pageAfterClick(key, before, agent)}`
    : result.message;
}

/** The tab a reading tool looks at, with its page open (a saved tab loads now). */
async function reading(args: Record<string, unknown>, agent: AgentRef | null): Promise<{ key: string; view: number }> {
  const key = targetOf(args, agent);
  if (key === null) throw new Error(NO_PAGE);
  const tab = tabOf(key);
  if (tab.view !== null) return { key, view: tab.view };
  if (!tab.pending) throw new Error(NO_PAGE);
  return { key, view: await ensureView(key) };
}

function listTabs(agent: AgentRef | null): string {
  return tabsResult(
    orderedTabs().map((t) => ({
      key: t.key,
      title: t.title,
      url: t.url,
      pinned: t.pinned,
      claudes: t.claudes,
      asked: !!t.request,
    })),
    claudeTabs.get(taskOf(agent)) ?? null,
  );
}

function selectForClaude(args: Record<string, unknown>, agent: AgentRef | null): string {
  const key = targetOf(args, agent);
  if (key === null) throw new Error("Name the tab to use, by its id from browser_tabs.");
  claudeTabs.set(taskOf(agent), key);
  const tab = tabOf(key);
  const whose = mayDrive(tab)
    ? "It is yours."
    : tab.pinned
      ? "It is the user's and pinned: you can only read it."
      : "It is the user's: you can read it; ask with browser_tab_request before clicking or typing in it.";
  return `Tab ${key} (${tab.url || "start page"}) is your current tab. ${whose}`;
}

function closeForClaude(args: Record<string, unknown>, agent: AgentRef | null): string {
  const key = targetOf(args, agent);
  if (key === null) throw new Error(NO_PAGE);
  const tab = tabOf(key);
  if (!mayDrive(tab) || tab.handed) return `Tab ${key} is the user's: it is theirs to close.`;
  if (tab.tookOver) return waitForUser(key);
  void release(key);
  closeTab(key);
  return `Closed tab ${key}.`;
}

type RequestChoice = { choice: "hand" | "copy" } | { choice: "decline"; reason?: string };

/**
 * Claude asks to click and type in one of the user's tabs. The question shows in the chat's panel
 * and on the tab itself; until it is answered Claude only reads the tab.
 */
/** `reason` as a sentence that the next one can follow. */
const sentenceEnd = (text: string) => (/[.!?。！？…]$/.test(text) ? text : `${text}.`);

async function requestTab(args: Record<string, unknown>, agent: AgentRef | null): Promise<string> {
  const key = targetOf(args, agent);
  if (key === null) throw new Error("Name the tab you ask for, by its id from browser_tabs.");
  const tab = tabOf(key);
  if (mayDrive(tab)) return `Tab ${key} is already yours.`;
  if (tab.pinned) return notYours(tab);
  if (tab.request) return `You already asked for tab ${key}: wait for the user's answer.`;
  const why = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!why) throw new Error("Say why you need this tab in `reason`: the user reads it before answering.");
  const reason = sentenceEnd(why);
  const title = tab.title || hostLabel(tab.url) || key;
  const answer = await new Promise<RequestChoice>((resolve) => {
    let withdraw = () => {};
    const done = (choice: RequestChoice) => {
      withdraw();
      updateTab(key, { request: null });
      resolve(choice);
    };
    updateTab(key, {
      request: {
        taskId: agent?.taskId ?? null,
        title: agent?.title ?? "",
        reason,
        answer: (choice, why) => done(choice === "decline" ? { choice, reason: why } : { choice }),
      },
    });
    if (agent?.taskId) {
      withdraw = askInAgentPanel({
        id: `browser-tab:${agent.taskId}:${key}`,
        taskId: agent.taskId,
        title: tx`Let Claude use your tab “${title}”?`,
        detail: tx`${reason} Until you answer, Claude only reads this tab.`,
        options: [
          { id: "hand", label: tx("Hand over this tab") },
          { id: "copy", label: tx("Open a copy for Claude instead") },
          { id: "decline", label: tx("Don't allow, tell Claude why…"), reason: tx("Why not? Claude reads this") },
        ],
        answer: (id, why) =>
          done(id === "decline" ? { choice: "decline", reason: why } : { choice: id as "hand" | "copy" }),
      });
    } else {
      // No panel to ask in: the tab's own row asks.
      void showTab(key, false);
    }
  });
  if (!hasTab(key)) return `Tab ${key} was closed before the user answered.`;
  if (answer.choice === "decline")
    return answer.reason
      ? `The user didn't hand over tab ${key}: ${answer.reason}`
      : `The user didn't hand over tab ${key}. Keep to your own tabs; you can still read theirs.`;
  if (answer.choice === "hand") {
    updateTab(key, { claudes: true, handed: true });
    claudeTabs.set(taskOf(agent), key);
    return `The user handed you tab ${key} (${tabOf(key).url}). You can click and type in it now; it is your current tab, and theirs again when you are done with it.`;
  }
  const url = tabOf(key).url;
  const copy = openClaudeTab(agent, /^https?:/.test(url) ? url : null);
  void ensureView(copy).catch(() => {});
  return `The user kept tab ${key} and opened a copy of it for you: tab ${copy}, at ${url}. It is your current tab. It starts from the address only, without what they typed into theirs.`;
}

async function run(tool: string, args: Record<string, unknown>, agent: AgentRef | null): Promise<unknown> {
  const limit = (fallback: number) => {
    const n = Number(args.limit);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : fallback;
  };
  switch (tool) {
    case "browser_navigate":
      return navigate(args, agent);
    case "browser_read": {
      const page = await browserNative.read((await reading(args, agent)).view);
      return `Read page · ${page.count} elements\n${page.text}`;
    }
    case "browser_find": {
      const found = await browserNative.find((await reading(args, agent)).view, String(args.query ?? ""));
      return found.text;
    }
    case "browser_click":
      return act("click", args, agent);
    case "browser_type":
      return act("type", args, agent);
    case "browser_screenshot": {
      const { key, view } = await reading(args, agent);
      const data = await browserNative.snapshot(view, true);
      const tab = tabOf(key);
      return {
        summary: `Screenshot of ${tab.url}`,
        url: tab.url,
        title: tab.title,
        $image: { data, mimeType: "image/jpeg" },
      };
    }
    case "browser_console": {
      const { key } = await reading(args, agent);
      const { summary, lines } = consoleResult(tabOf(key).console, args.level as string | undefined, limit(50));
      return `${summary}\n${lines}`;
    }
    case "browser_network": {
      const { key } = await reading(args, agent);
      const { summary, lines } = networkResult(tabOf(key).network, limit(50));
      return `${summary}\n${lines}`;
    }
    case "browser_tabs":
      return listTabs(agent);
    case "browser_tab_new": {
      if (typeof args.url === "string" && args.url.trim()) return navigate(args, agent, true);
      const key = openClaudeTab(agent);
      await reveal();
      return `Opened tab ${key}. It is your current tab: open a page in it with browser_navigate.`;
    }
    case "browser_tab_select":
      return selectForClaude(args, agent);
    case "browser_tab_close":
      return closeForClaude(args, agent);
    case "browser_tab_request":
      return requestTab(args, agent);
    default:
      throw new Error(`Unknown browser tool ${tool}`);
  }
}

/** Runs Claude's browser tool `tool` and answers with its result. */
export async function runAgentTool(
  tool: string,
  args: Record<string, unknown>,
  agent: AgentRef | null,
): Promise<unknown> {
  const result = await run(tool, args, agent);
  const notice = notices.get(taskOf(agent));
  if (notice === undefined || typeof result !== "string") return result;
  notices.delete(taskOf(agent));
  return `${notice}\n${result}`;
}

/** Every tab is the user's again (the Browser tab closed). */
export function releaseAll() {
  for (const timer of idle.values()) clearTimeout(timer);
  idle.clear();
  toldToWait.clear();
  notices.clear();
  for (const tab of Object.values(useBrowser.getState().tabs)) if (tab.agent) void release(tab.key);
}
