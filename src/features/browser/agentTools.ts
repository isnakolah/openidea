/**
 * Claude's browser tools (`browser_navigate`, `browser_read`…), run in the project's browser tab.
 * Each answers Claude with text (or, for a screenshot, JSON with the image). Sites outside the
 * project's localhost ask the user first, in the agent's panel; the project's run configuration
 * starts when Claude opens its app and it isn't running.
 */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { askInAgentPanel, useWebRunConfigs, type WebRunConfig } from "@/workbench/contributions";
import { addressToUrl, configFor, consoleResult, declinedMessage, hostLabel, isLoopback, networkResult } from "./model";
import { browserNative } from "./native";
import { ensureView, MAIN_TAB, showTab, tabOf, updateTab, type AgentUse } from "./store";

export interface AgentRef {
  taskId: string;
  title: string;
  provider: string;
  branch: string | null;
}

/** How long Claude keeps the browser after its last call: then the pane is the user's again. */
const IDLE_MS = 60_000;
/** How long an app Claude started gets to answer. */
const APP_START_MS = 180_000;
const NO_PAGE = "No page is open in the browser: open one with browser_navigate first.";
const TOOK_OVER =
  "Paused, you took over. The user took over the browser; wait until they hand it back before using it again.";

let idle: ReturnType<typeof setTimeout> | undefined;

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Claude has the browser: the toolbar shows it, and the user's first click or key takes over. */
async function claim(agent: AgentRef | null, doing: string | null): Promise<number> {
  const view = await ensureView(MAIN_TAB);
  const use: AgentUse = { taskId: agent?.taskId ?? null, title: agent?.title ?? "", doing };
  updateTab(MAIN_TAB, { agent: use });
  if (!tabOf(MAIN_TAB).tookOver) await browserNative.setDriving(view, true);
  clearTimeout(idle);
  idle = setTimeout(() => void release(), IDLE_MS);
  return view;
}

/** Claude is done with the browser (idle, or its task ended). */
export async function release(): Promise<void> {
  clearTimeout(idle);
  const tab = tabOf(MAIN_TAB);
  updateTab(MAIN_TAB, { agent: null, tookOver: false });
  if (tab.view !== null) await browserNative.setDriving(tab.view, false).catch(() => {});
}

function doneDoing() {
  updateTab(MAIN_TAB, (t) => (t.agent ? { agent: { ...t.agent, doing: null } } : {}));
}

const runOpens = new Map<string, () => void>();

/** The run feature opened its app's URL (the app answers): a navigation waiting on it goes on. */
export function runOpened(configId: string | undefined) {
  if (!configId) return;
  runOpens.get(configId)?.();
  runOpens.delete(configId);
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
    void showTab(MAIN_TAB, false);
    updateTab(MAIN_TAB, {
      ask: {
        site,
        reason,
        answer: (choice, why) => {
          updateTab(MAIN_TAB, { ask: null });
          resolve(choice === "decline" ? { choice, reason: why } : { choice });
        },
      },
    });
  });
}

async function navigate(args: Record<string, unknown>, agent: AgentRef | null): Promise<string> {
  const url = addressToUrl(String(args.url ?? ""));
  if (!url) throw new Error(`"${String(args.url ?? "")}" is not a web address.`);
  if (tabOf(MAIN_TAB).tookOver) return TOOK_OVER;
  const access = await browserNative.siteAccess(url);
  if (access.kind === "refused") throw new Error(access.reason);
  if (access.kind === "needsApproval") {
    const answer = await askSite(access.site, typeof args.reason === "string" ? args.reason : null, agent);
    if (answer.choice === "decline") return declinedMessage(access.site, answer.reason);
    await browserNative.allowSite(access.site, answer.choice === "always");
  }
  let started = "";
  const config = configFor(useWebRunConfigs.getState().configs, url);
  if (config) {
    const app = await ensureApp(config, url, () =>
      updateTab(MAIN_TAB, {
        agent: { taskId: agent?.taskId ?? null, title: agent?.title ?? "", doing: tx`starting ${config.name}` },
      }),
    );
    if (app === "timedOut")
      return `Started ${config.name}, but its app didn't answer at ${config.url} within 3 minutes: check the Run tool window.`;
    if (app === "started") started = `Started ${config.name}. `;
  }
  await showTab(MAIN_TAB, false);
  const view = await claim(agent, tx`opening ${hostLabel(url)}`);
  const state = await browserNative.navigate(view, url, true);
  doneDoing();
  const tab = tabOf(MAIN_TAB);
  switch (state.kind) {
    case "loaded":
      return `${started}Opened ${tab.url || url}${tab.title ? ` (“${tab.title}”)` : ""}. Read it with browser_read.`;
    case "loading":
      return `${started}${url} is still loading. Read it with browser_read when it's ready.`;
    case "failed":
      // A local app no configuration is known to serve: the IDE runs it, not a shell.
      if (!config && isLoopback(url))
        return `Could not open ${url}: ${state.message} If it is this project's app, start it with execute_run_configuration (get_run_configurations lists them) and call browser_navigate again.`;
      return `${started}Could not open ${url}: ${state.message}`;
    case "blocked":
      return `The page went on to ${state.site}, which the user hasn't allowed in this project. Call browser_navigate with that address to ask them.`;
  }
}

async function act(tool: "click" | "type", args: Record<string, unknown>, agent: AgentRef | null): Promise<string> {
  const tab = tabOf(MAIN_TAB);
  if (tab.view === null) throw new Error(NO_PAGE);
  if (tab.tookOver) return TOOK_OVER;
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
  const view = await claim(agent, doing);
  const pill = tx`Claude · ${doing}`;
  const animate = !reducedMotion();
  const result =
    tool === "click"
      ? await browserNative.click(view, reference, pill, animate)
      : await browserNative.type(view, reference, String(args.text ?? ""), pill, animate);
  doneDoing();
  if (result.tookOver) {
    updateTab(MAIN_TAB, { tookOver: true });
    return TOOK_OVER;
  }
  return result.message;
}

function needView(): number {
  const view = tabOf(MAIN_TAB).view;
  if (view === null) throw new Error(NO_PAGE);
  return view;
}

/** Runs Claude's browser tool `tool` and answers with its result. */
export async function runAgentTool(
  tool: string,
  args: Record<string, unknown>,
  agent: AgentRef | null,
): Promise<unknown> {
  const limit = (fallback: number) => {
    const n = Number(args.limit);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : fallback;
  };
  switch (tool) {
    case "browser_navigate":
      return navigate(args, agent);
    case "browser_read": {
      const page = await browserNative.read(needView());
      return `Read page · ${page.count} elements\n${page.text}`;
    }
    case "browser_find": {
      const found = await browserNative.find(needView(), String(args.query ?? ""));
      return found.text;
    }
    case "browser_click":
      return act("click", args, agent);
    case "browser_type":
      return act("type", args, agent);
    case "browser_screenshot": {
      const data = await browserNative.snapshot(needView(), true);
      const tab = tabOf(MAIN_TAB);
      return {
        summary: `Screenshot of ${tab.url}`,
        url: tab.url,
        title: tab.title,
        $image: { data, mimeType: "image/jpeg" },
      };
    }
    case "browser_console": {
      needView();
      const { summary, lines } = consoleResult(tabOf(MAIN_TAB).console, args.level as string | undefined, limit(50));
      return `${summary}\n${lines}`;
    }
    case "browser_network": {
      needView();
      const { summary, lines } = networkResult(tabOf(MAIN_TAB).network, limit(50));
      return `${summary}\n${lines}`;
    }
    default:
      throw new Error(`Unknown browser tool ${tool}`);
  }
}
