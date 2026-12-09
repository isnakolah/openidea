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

/** The address as shown in the field: without `https://`, keeping `http://` visible. */
export function displayUrl(url: string): string {
  if (url === "about:blank") return "";
  return url.replace(/^https:\/\//, "").replace(/\/$/, "");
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
