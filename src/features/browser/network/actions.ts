/**
 * The Network tool window's request actions (its right-click and ⋯ menus): each takes
 * `{ tab, id }` (a browser tab and a request of it), else the window's selected request.
 */
import { executeAction, getAction, type Action } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { tx } from "@/platform/i18n";
import {
  maybeEditorService,
  notifications,
  toolWindowService,
  type NetworkHandlerLink,
} from "@/workbench/contributions";
import type { MenuItem } from "@/ui";
import type { NetworkEntry } from "../model";
import { browserNative } from "../native";
import { tabOf } from "../store";
import { bodyOf, requestKey, useNetworkLinks } from "./links";
import { agentDraft, curlOf, displayPath, httpFileOf } from "./model";
import { requestOf, selectRequest, useNetworkUi } from "./state";

export const NETWORK_TOOL_WINDOW = "browserNetwork";
export const CONSOLE_TOOL_WINDOW = "browserConsole";

/** The agents feature's action: a draft in the agent message field, for the user to send. */
const ASK_AGENT = "agents.askAboutNetworkRequest";
/** The HTTP client's action: a new scratch `.http` file with the given text. */
const NEW_HTTP_REQUEST = "http.newRequest";
const TOGGLE_BREAKPOINT = "debug.toggleBreakpoint";

const linkOf = (e: NetworkEntry): NetworkHandlerLink | null | undefined =>
  useNetworkLinks.getState().handlers[requestKey(e)];

/** Where ⌘B goes: the first hop's use case (the code that does the work), else its handler or route. */
export function handlerTarget(link: NetworkHandlerLink | null | undefined): { path: string; line: number } | null {
  const hop = link?.hops?.[0];
  return hop?.useCase ?? link?.handler ?? hop?.route ?? link?.endpoint ?? null;
}

async function openAt(target: { path: string; line: number } | null, focus = true) {
  if (!target) return false;
  await maybeEditorService()?.openFile(target.path, { selection: { line: target.line, col: 0 }, focus });
  return true;
}

function noHandler() {
  notifications().notify({ level: "info", title: tx("No code in this project handled this request") });
}

async function copy(text: string, what: string) {
  await writeClipboardText(text);
  notifications().notify({ level: "info", title: what, key: "browser.network.copied" });
}

const has = (arg: unknown) => requestOf(arg) !== null;
const hasHandler = (arg: unknown) => {
  const r = requestOf(arg);
  return !!r && !!handlerTarget(linkOf(r.entry));
};

/** The lines naming where a request was handled, for the agent's draft. */
function handledBy(link: NetworkHandlerLink | null | undefined): string[] {
  const at = (r: { path: string; line: number } | undefined) => (r ? `${r.path}:${r.line + 1}` : "");
  return (link?.hops ?? []).map((h) =>
    [`${h.label}: ${h.method} ${h.template} — ${at(h.route)}`, h.useCase && `  use case ${at(h.useCase)}`]
      .filter(Boolean)
      .join("\n"),
  );
}

export function networkActions(): Action[] {
  return [
    {
      id: "browser.showNetwork",
      title: "Network",
      category: "Browser",
      description: "Show the requests of the built-in browser's pages and the code that handled them",
      icon: "toolwindow-browser-network",
      when: "projectOpen",
      keywords: ["browser", "requests", "fetch", "xhr", "devtools"],
      run: ({ arg }) => {
        const tab = (arg as { tab?: string } | undefined)?.tab;
        if (tab) useNetworkUi.setState({ networkPage: tab });
        toolWindowService().show(NETWORK_TOOL_WINDOW, true);
      },
    },
    {
      id: "browser.showConsole",
      title: "Console",
      category: "Browser",
      description: "Show the console messages of the built-in browser's pages",
      icon: "toolwindow-browser-console",
      when: "projectOpen",
      keywords: ["browser", "console", "log", "devtools"],
      run: ({ arg }) => {
        const tab = (arg as { tab?: string } | undefined)?.tab;
        if (tab) useNetworkUi.setState({ consolePage: tab });
        toolWindowService().show(CONSOLE_TOOL_WINDOW, true);
      },
    },
    {
      id: "browser.network.openHandler",
      title: "Open Handler",
      category: "Browser",
      description: "Open the code that handled the selected request",
      icon: "external-link",
      when: "projectOpen",
      keyWhen: "browserNetworkFocus",
      enabled: ({ arg }) => hasHandler(arg),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        if (r && !(await openAt(handlerTarget(linkOf(r.entry))))) noHandler();
      },
    },
    {
      id: "browser.network.toggleHandlerBreakpoint",
      title: "Toggle Breakpoint in Handler",
      category: "Browser",
      description: "Set or remove a line breakpoint where the selected request is handled",
      icon: "breakpoint",
      when: "projectOpen",
      enabled: ({ arg }) => hasHandler(arg) && !!getAction(TOGGLE_BREAKPOINT),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        if (!r) return;
        if (!(await openAt(handlerTarget(linkOf(r.entry))))) return noHandler();
        await executeAction(TOGGLE_BREAKPOINT);
      },
    },
    {
      id: "browser.network.replay",
      title: "Replay Request",
      category: "Browser",
      description: "Send the selected request again from the page, with its cookies; it shows as a new row",
      icon: "rerun",
      when: "projectOpen",
      keyWhen: "browserNetworkFocus",
      enabled: ({ arg }) => has(arg),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        const view = r ? tabOf(r.tab).view : null;
        if (!r || view === null) return;
        const before = new Set(tabOf(r.tab).network.map((e) => e.id));
        try {
          await browserNative.replay(view, r.entry.id);
        } catch (error) {
          notifications().notify({
            level: "error",
            title: tx("Couldn't replay the request"),
            body: error instanceof Error ? error.message : String(error),
          });
          return;
        }
        const replayed = tabOf(r.tab).network.find((e) => !before.has(e.id) && e.url === r.entry.url);
        if (replayed) selectRequest(r.tab, replayed.id);
      },
    },
    {
      id: "browser.network.openAsHttp",
      title: "Open as .http",
      category: "Browser",
      description: "Open the selected request in the HTTP client as a scratch file, credentials redacted",
      icon: "file-http",
      when: "projectOpen",
      enabled: ({ arg }) => has(arg) && !!getAction(NEW_HTTP_REQUEST),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        const view = r ? tabOf(r.tab).view : null;
        if (!r) return;
        const body = view === null ? null : await bodyOf(view, r.entry);
        const title = `${r.entry.method} ${displayPath(r.entry.url, tabOf(r.tab).url)}`;
        await executeAction(NEW_HTTP_REQUEST, { text: httpFileOf(r.entry, body?.payload ?? null, title) });
      },
    },
    {
      id: "browser.network.copyAsCurl",
      title: "Copy as cURL",
      category: "Browser",
      description: "Copy the selected request as a curl command, with Authorization and Cookie redacted",
      icon: "copy",
      when: "projectOpen",
      enabled: ({ arg }) => has(arg),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        const view = r ? tabOf(r.tab).view : null;
        if (!r) return;
        const body = view === null ? null : await bodyOf(view, r.entry);
        await copy(curlOf(r.entry, body?.payload ?? null), tx("Copied as cURL · credentials redacted"));
      },
    },
    {
      id: "browser.network.copyUrl",
      title: "Copy URL",
      category: "Browser",
      description: "Copy the selected request's URL",
      icon: "copy",
      when: "projectOpen",
      enabled: ({ arg }) => has(arg),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        if (r) await copy(r.entry.url, tx("Copied the URL"));
      },
    },
    {
      id: "browser.network.copyResponseBody",
      title: "Copy Response Body",
      category: "Browser",
      description: "Copy the text the selected request got back",
      icon: "copy",
      when: "projectOpen",
      enabled: ({ arg }) => !!requestOf(arg)?.entry.hasBody,
      run: async ({ arg }) => {
        const r = requestOf(arg);
        const view = r ? tabOf(r.tab).view : null;
        if (!r || view === null) return;
        const body = await bodyOf(view, r.entry);
        if (body?.response != null) await copy(body.response, tx("Copied the response body"));
      },
    },
    {
      id: "browser.network.showServerLog",
      title: "Show Server Log for This Trace",
      category: "Browser",
      description: "Show the selected request's lines in its services' run consoles, matched by its trace id",
      icon: "toolwindow-run",
      when: "projectOpen",
      enabled: ({ arg }) => !!requestOf(arg)?.entry.traceId,
      run: ({ arg }) => {
        const r = requestOf(arg);
        if (!r) return;
        selectRequest(r.tab, r.entry.id);
        useNetworkUi.setState({ networkPage: r.tab, detailTab: "log:0" });
        toolWindowService().show(NETWORK_TOOL_WINDOW, true);
      },
    },
    {
      id: "browser.network.askAgent",
      title: "Ask the Agent About This Request",
      category: "Browser",
      description: "Add the selected request, its response and its server log to the agent message, to review and send",
      icon: "toolwindow-agents",
      when: "projectOpen",
      enabled: ({ arg }) => has(arg) && !!getAction(ASK_AGENT),
      run: async ({ arg }) => {
        const r = requestOf(arg);
        if (!r) return;
        const view = tabOf(r.tab).view;
        const body = view === null ? null : await bodyOf(view, r.entry);
        const link = linkOf(r.entry);
        const traceLogs = r.entry.traceId ? useNetworkLinks.getState().hopLogs[r.entry.traceId] : undefined;
        const logs = (traceLogs ?? []).flatMap((h) => (h.lines ?? []).map((l) => `[${h.label}] ${l}`));
        const failed = !!r.entry.error || (r.entry.status ?? 0) >= 400;
        const draft = agentDraft(r.entry, {
          payload: body?.payload ?? null,
          response: body?.response ?? null,
          handledBy: handledBy(link),
          logs,
          question: failed ? tx("Why does this request fail?") : tx("Look at this request."),
        });
        const target = handlerTarget(link);
        await executeAction(ASK_AGENT, { draft, paths: target ? [{ path: target.path, line: target.line + 1 }] : [] });
      },
    },
  ];
}

/** The right-click and ⋯ menu of request `id` of browser tab `tab`. */
export function requestMenu(tab: string, id: number): MenuItem[] {
  const arg = { tab, id };
  const item = (action: string): MenuItem => ({ kind: "action", action, arg });
  return [
    item("browser.network.openHandler"),
    item("browser.network.toggleHandlerBreakpoint"),
    item("browser.network.replay"),
    { kind: "separator" },
    item("browser.network.openAsHttp"),
    item("browser.network.copyAsCurl"),
    item("browser.network.copyUrl"),
    item("browser.network.copyResponseBody"),
    { kind: "separator" },
    item("browser.network.showServerLog"),
    item("browser.network.askAgent"),
  ];
}
