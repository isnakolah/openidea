/** Pure helpers of the built-in browser: addresses, sizes, tool results, overlap and colours. */

export interface ConsoleEntry {
  id: number;
  timeMs: number;
  level: "debug" | "log" | "info" | "warn" | "error";
  text: string;
}

export interface NetworkEntry {
  id: number;
  method: string;
  url: string;
  status: number | null;
  startedMs: number;
  durationMs: number | null;
  traceId: string | null;
  error: string | null;
  /** `fetch`, `xhr`, or `document` for a page loaded as a whole. */
  via: string;
  requestHeaders: [string, string][];
  responseHeaders: [string, string][];
  contentType: string | null;
  size: number | null;
  /** A request body is kept in memory; read it with `browser_network_body`. */
  hasPayload: boolean;
  /** A text response body is kept in memory; read it with `browser_network_body`. */
  hasBody: boolean;
}

/** What a request sent and got back, read on demand. */
export interface NetworkBody {
  payload: string | null;
  response: string | null;
  truncated: boolean;
}

export type Access =
  | { kind: "free" }
  | { kind: "approved" }
  | { kind: "needsApproval"; site: string }
  | { kind: "refused"; reason: string };

export type LoadState =
  | { kind: "loaded" }
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "blocked"; site: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** What the user typed in the address field, as a URL: a scheme is added, `localhost:5000` works. */
export function addressToUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^about:blank$/i.test(text)) return "about:blank";
  if (/^https?:\/\//i.test(text)) return parse(text) ? text : null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null;
  const host = text.split(/[/?#]/)[0]!.toLowerCase();
  const bare = host.replace(/:\d+$/, "");
  const local = LOOPBACK.has(bare) || bare.endsWith(".localhost") || /^\d+\.\d+\.\d+\.\d+$/.test(bare);
  if (!local && !bare.includes(".")) return null;
  const url = `${local ? "http" : "https"}://${text}`;
  return parse(url) ? url : null;
}

export function isLoopback(url: string): boolean {
  const u = parse(url);
  return !!u && (LOOPBACK.has(u.hostname) || u.hostname.endsWith(".localhost"));
}

/** `localhost:57293`, `docs.stripe.com`: what the status bar and tab name a page by. */
export function hostLabel(url: string): string {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return "";
  return u.host;
}

/**
 * The address as shown in the field: without `https://`, keeping `http://` visible except for an
 * app on this machine, where it is the usual case and the short field has no room for it.
 */
export function displayUrl(url: string): string {
  if (url === "about:blank") return "";
  const scheme = isLoopback(url) ? /^https?:\/\// : /^https:\/\//;
  return url.replace(scheme, "").replace(/\/$/, "");
}

/** The address field's badge: a lock, the local development certificate, or not secure. */
export function securityBadge(url: string): "secure" | "devCert" | "insecure" | null {
  const u = parse(url);
  if (!u) return null;
  if (u.protocol === "https:") return isLoopback(url) ? "devCert" : "secure";
  if (u.protocol === "http:") return isLoopback(url) ? null : "insecure";
  return null;
}

export function portOf(url: string): number | null {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  return u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
}

/** The localhost ports of the project's web run configurations: Claude opens those freely. */
export function projectPorts(urls: readonly string[]): number[] {
  const ports = new Set<number>();
  for (const url of urls) {
    const port = isLoopback(url) ? portOf(url) : null;
    if (port) ports.add(port);
  }
  return [...ports].sort((a, b) => a - b);
}

/** The run configuration whose app serves `url` (same scheme, host and port). */
export function configFor<T extends { url: string }>(configs: readonly T[], url: string): T | undefined {
  const target = parse(url);
  if (!target) return undefined;
  const same = (a: URL, b: URL) =>
    a.protocol === b.protocol &&
    portOf(a.href) === portOf(b.href) &&
    (a.hostname === b.hostname || (LOOPBACK.has(a.hostname) && LOOPBACK.has(b.hostname)));
  return configs.find((c) => {
    const u = parse(c.url);
    return !!u && same(u, target);
  });
}

/** Page sizes the toolbar offers; `null` fills the pane. */
export const PAGE_SIZES: readonly ({ width: number; height: number } | null)[] = [
  null,
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

/** The page's rectangle inside the pane for a chosen size: centred, never larger than the pane. */
export function pageRect(
  pane: { width: number; height: number },
  size: { width: number; height: number } | null,
): { x: number; y: number; width: number; height: number } {
  if (!size) return { x: 0, y: 0, width: pane.width, height: pane.height };
  const width = Math.min(size.width, pane.width);
  const height = Math.min(size.height, pane.height);
  return { x: Math.round((pane.width - width) / 2), y: 0, width, height };
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const isEmpty = (r: Rect) => r.right <= r.left || r.bottom <= r.top;

export const intersects = (a: Rect, b: Rect) =>
  !isEmpty(a) && !isEmpty(b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** `#d97757`, `rgb(217 119 87)` or `rgb(217, 119, 87)` as sRGB 0–1, for Claude's native pointer. */
export function cssColorToRgb(value: string): [number, number, number] | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join("") : hex[1]!;
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/i.exec(text);
  if (rgb) return [1, 2, 3].map((i) => Math.min(255, Number(rgb[i])) / 255) as [number, number, number];
  return null;
}

const LEVEL_ORDER = { debug: 0, log: 1, info: 2, warn: 3, error: 4 } as const;

export function formatClock(timeMs: number): string {
  const d = new Date(timeMs);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return "";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

/** The path and query of a request to the page's own origin; the whole URL otherwise. */
export function shortUrl(url: string, pageUrl: string): string {
  const u = parse(url);
  const page = parse(pageUrl);
  if (!u) return url;
  return page && u.origin === page.origin ? `${u.pathname}${u.search}` : url;
}

/** `browser_console`'s answer: one line per message, oldest first. */
export function consoleResult(entries: readonly ConsoleEntry[], level: string | undefined, limit: number) {
  const min = LEVEL_ORDER[(level as keyof typeof LEVEL_ORDER) ?? "log"] ?? 1;
  const shown = entries.filter((e) => LEVEL_ORDER[e.level] >= min).slice(-limit);
  const errors = shown.filter((e) => e.level === "error").length;
  return {
    summary: shown.length
      ? `Console · ${shown.length} message${shown.length === 1 ? "" : "s"}${errors ? `, ${errors} error${errors === 1 ? "" : "s"}` : ""}`
      : "Console · no messages",
    lines: shown.map((e) => `${formatClock(e.timeMs)} ${e.level}: ${e.text}`).join("\n") || "No console messages.",
  };
}

/** `browser_network`'s answer: one line per request, oldest first. */
export function networkResult(entries: readonly NetworkEntry[], limit: number) {
  const shown = entries.slice(-limit);
  const failed = shown.filter((e) => e.error || (e.status ?? 0) >= 400).length;
  const line = (e: NetworkEntry) =>
    [
      e.method,
      e.url,
      e.status ?? (e.error ? "failed" : "pending"),
      formatDuration(e.durationMs),
      e.traceId ? `trace ${e.traceId}` : "",
      e.error ?? "",
    ]
      .filter((part) => part !== "")
      .join(" ");
  return {
    summary: shown.length ? `Requests · ${shown.length}${failed ? `, ${failed} failed` : ""}` : "Requests · none",
    lines: shown.map(line).join("\n") || "No fetch or XHR requests yet.",
  };
}

/** What a site approval answers Claude when the user declines, with their reason. */
export function declinedMessage(site: string, reason: string | undefined): string {
  return reason
    ? `The user didn't allow opening ${site}: ${reason}`
    : `The user didn't allow opening ${site}. Don't try it again; ask them if you need it.`;
}

/** The most tabs a workspace keeps: past it a new tab takes the place of an old one. */
export const TAB_CAP = 12;

/** What the tab row and the tab rules need to know of a tab. */
export interface TabFacts {
  key: string;
  pinned: boolean;
  /** Claude opened it, or the user handed it over. */
  claudes: boolean;
}

/**
 * The tab a new one replaces once the workspace is at its cap: the oldest that is neither pinned
 * nor Claude's (`tabs` are in the order they were opened). None when every tab is one of those.
 */
export function tabToReplace(tabs: readonly TabFacts[], cap = TAB_CAP): string | null {
  if (tabs.length < cap) return null;
  return tabs.find((t) => !t.pinned && !t.claudes)?.key ?? null;
}

/** The tab ⌘W closes: the selected one, or (it is pinned) the next that is not. */
export function tabToClose(order: readonly TabFacts[], selected: string | null): string | null {
  const at = order.findIndex((t) => t.key === selected);
  if (at < 0) return null;
  for (let i = 0; i < order.length; i++) {
    const tab = order[(at + i) % order.length]!;
    if (!tab.pinned) return tab.key;
  }
  return null;
}

/** The tab shown after `closed` goes: its right neighbour, else its left. */
export function tabAfterClose(order: readonly string[], closed: string, selected: string | null): string | null {
  if (selected !== closed) return selected;
  const at = order.indexOf(closed);
  return order[at + 1] ?? order[at - 1] ?? null;
}

/** `order` with pinned tabs first, each group in its own order. */
export function pinnedFirst<T extends { pinned: boolean }>(tabs: readonly T[]): T[] {
  return [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
}

/** Widths of the tab row's parts, in CSS pixels (`Browser.module.css` draws them at these sizes). */
export const ROW = {
  gap: 2,
  pin: 30,
  divider: 9,
  selectedMin: 200,
  selectedNarrow: 150,
  tabMin: 72,
  tabIcon: 30,
  newTab: 26,
} as const;

export interface RowLayout {
  /** Inactive tabs show their favicon only; the selected tab's close and the page menu move into the overflow menu. */
  narrow: boolean;
  /** Tabs drawn in the row, after the pinned ones and the selected tab. */
  shown: string[];
  /** Tabs listed in the overflow menu. */
  overflow: string[];
}

/**
 * How the tabs fit a tab list `width` wide. Pinned tabs and the selected one always show; the
 * others shrink to `ROW.tabMin`, then to their favicon, then move into the overflow menu.
 */
export function rowLayout(width: number, pinned: number, others: readonly string[]): RowLayout {
  const step = (size: number) => size + ROW.gap;
  const fixed = pinned * step(ROW.pin) + (pinned ? step(ROW.divider) : 0) + step(ROW.newTab);
  if (width <= 0 || fixed + step(ROW.selectedMin) + others.length * step(ROW.tabMin) <= width)
    return { narrow: false, shown: [...others], overflow: [] };
  const room = width - fixed - step(ROW.selectedNarrow);
  const fit = Math.max(0, Math.min(others.length, Math.floor(room / step(ROW.tabIcon))));
  return { narrow: true, shown: others.slice(0, fit), overflow: others.slice(fit) };
}

/** A tab's stand-in favicon: a letter on one of a few colours, steady for a site. */
export function tileOf(url: string, title: string): { letter: string; tone: number } {
  const host = hostLabel(url);
  const text = (title || host).replace(/[^\p{L}\p{N}]/gu, "");
  let hash = 0;
  for (const ch of host || title) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return { letter: (text[0] ?? "").toUpperCase(), tone: hash % 4 };
}

/** `3/6` from Claude's `step` argument, when it is a sane done/total. */
export function stepOf(value: unknown): string | null {
  const m = typeof value === "string" ? /^\s*(\d{1,3})\s*(?:\/|of)\s*(\d{1,3})\s*$/.exec(value) : null;
  if (!m) return null;
  const done = Number(m[1]);
  const total = Number(m[2]);
  return total > 0 && done <= total ? `${done}/${total}` : null;
}

/** A saved tab: its address and whose it is. Pages load again when first shown. */
export interface SavedTab {
  url: string;
  title: string;
  pinned: boolean;
  claudes: boolean;
}

export interface SavedTabs {
  tabs: SavedTab[];
  selected: number;
  recent: { url: string; title: string }[];
}

/** Reads what `localStorage` holds for a workspace's tabs; anything malformed is dropped. */
export function parseSavedTabs(raw: string | null): SavedTabs | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<SavedTabs> | null;
    if (!data || !Array.isArray(data.tabs)) return null;
    const tabs = data.tabs
      .filter((t): t is SavedTab => !!t && typeof t.url === "string")
      .slice(0, TAB_CAP)
      .map((t) => ({
        url: t.url,
        title: typeof t.title === "string" ? t.title : "",
        pinned: t.pinned === true,
        // A pinned tab is always the user's.
        claudes: t.claudes === true && t.pinned !== true,
      }));
    const recent = Array.isArray(data.recent)
      ? data.recent.filter((r) => !!r && typeof r.url === "string" && typeof r.title === "string").slice(0, 8)
      : [];
    const selected = Number.isInteger(data.selected) ? Math.max(0, Math.min(data.selected!, tabs.length - 1)) : 0;
    return { tabs: pinnedFirst(tabs), selected, recent };
  } catch {
    return null;
  }
}

/** `browser_tabs`' answer: one line per tab, in the row's order. */
export function tabsResult(
  tabs: readonly { key: string; title: string; url: string; pinned: boolean; claudes: boolean; asked: boolean }[],
  current: string | null,
): string {
  if (!tabs.length) return "No tabs are open in the browser. Open one with browser_navigate or browser_tab_new.";
  const whose = (t: (typeof tabs)[number]) =>
    t.pinned
      ? "the user's, pinned (never yours)"
      : t.claudes
        ? "yours"
        : t.asked
          ? "the user's, you asked for it"
          : "the user's (read only for you)";
  const lines = tabs.map(
    (t) =>
      `${t.key}${t.key === current ? " (current)" : ""} · ${t.title || "Untitled"} · ${t.url || "start page"} · ${whose(t)}`,
  );
  return `Browser tabs · ${tabs.length}\n${lines.join("\n")}`;
}

/**
 * What each chat does in this browser, by task id, as Sessions shows it. A chat with several tabs
 * is named by the one it acts in now. `said` remembers each chat's last action between calls, so
 * the line doesn't blink between two of them; chats that left are forgotten.
 */
export function chatActivity(
  tabs: readonly { url: string; agent: { taskId: string | null; doing: string | null } | null }[],
  said: Map<string, string>,
): Map<string, { doing: string | null; address: string; tabs: number }> {
  const byTask = new Map<string, { doing: string | null; address: string; tabs: number }>();
  for (const tab of tabs) {
    const task = tab.agent?.taskId;
    if (!task) continue;
    const doing = tab.agent?.doing ?? null;
    if (doing) said.set(task, doing);
    if (byTask.has(task) && !doing) continue;
    byTask.set(task, { doing: said.get(task) ?? null, address: displayUrl(tab.url), tabs: tabs.length });
  }
  for (const task of [...said.keys()]) if (!byTask.has(task)) said.delete(task);
  return byTask;
}
