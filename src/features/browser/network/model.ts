/**
 * Pure helpers of the Network tool window: what a request is (your app, Azure AD B2C, telemetry),
 * how it reads (path, B2C step, decoded `tx`), how it is copied (cURL, `.http`, with credentials
 * redacted), and what the server logs say about it (error, SQL, time split).
 */
import type { NetworkEntry } from "../model";

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|(?:[\w-]+\.)*localhost)$/i;

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** The path and query, for a request to the page's own origin; host and path otherwise. */
export function displayPath(url: string, pageUrl: string): string {
  const u = parse(url);
  if (!u) return url;
  const page = parse(pageUrl);
  if (page && page.origin === u.origin) return `${u.pathname}${u.search}`;
  return `${u.host}${u.pathname}${u.search}`;
}

export const isFailed = (e: Pick<NetworkEntry, "error" | "status">) => !!e.error || (e.status ?? 0) >= 400;

// ---------------------------------------------------------------------------
// What a request is

export type RequestKind =
  /** A request to an app on this machine: linked to the code that handled it. */
  | { kind: "local" }
  /** Telemetry the page sends (App Insights…): labelled, and hidden with "Hide telemetry". */
  | { kind: "telemetry"; label: string }
  /** Azure AD B2C's own endpoints or pages: not your code. */
  | { kind: "b2c"; page: boolean }
  | { kind: "remote" };

const TELEMETRY: readonly [RegExp, string][] = [
  [/(?:^|\.)dc\.services\.visualstudio\.com$/i, "App Insights"],
  [/(?:^|\.)applicationinsights\.azure\.com$/i, "App Insights"],
  [/(?:^|\.)monitor\.azure\.com$/i, "App Insights"],
  [/(?:^|\.)google-analytics\.com$/i, "Google Analytics"],
  [/(?:^|\.)googletagmanager\.com$/i, "Google Tag Manager"],
  [/(?:^|\.)sentry\.io$/i, "Sentry"],
  [/(?:^|\.)clarity\.ms$/i, "Clarity"],
];

/** `B2C_1_signin`, `B2C_1A_signin_and_migrate`. */
const POLICY = /^b2c_1a?_[\w-]+$/i;

function b2cPolicyIn(u: URL): string | null {
  const fromPath = u.pathname
    .split("/")
    .map((s) => decodeSegment(s))
    .find((s) => POLICY.test(s));
  return fromPath ?? (POLICY.test(u.searchParams.get("p") ?? "") ? u.searchParams.get("p") : null);
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function classify(entry: Pick<NetworkEntry, "url" | "via" | "contentType">, pageUrl: string): RequestKind {
  const u = parse(entry.url);
  if (!u) return { kind: "remote" };
  for (const [host, label] of TELEMETRY) if (host.test(u.hostname)) return { kind: "telemetry", label };
  if (LOOPBACK.test(u.hostname)) return { kind: "local" };
  if (/\.b2clogin\.com$/i.test(u.hostname) || b2cPolicyIn(u)) return { kind: "b2c", page: false };
  // B2C's custom page templates (HTML on blob storage) while the page is a B2C step.
  const page = parse(pageUrl);
  if (page && b2cPolicyIn(page) && /\.html?$/i.test(u.pathname)) return { kind: "b2c", page: true };
  return { kind: "remote" };
}

// ---------------------------------------------------------------------------
// Azure AD B2C

export interface B2cInfo {
  /** The host serving B2C: a custom domain or `<tenant>.b2clogin.com`. */
  host: string;
  tenant: string;
  /** The tenant segment repeats the host (B2C's custom-domain form). */
  customDomain: boolean;
  policy: string | null;
  /** `SelfAsserted → emailVerificationControl · SendCode`. */
  step: string | null;
  /** The `tx` query value, as sent. */
  tx: string | null;
}

export function b2cInfo(url: string): B2cInfo | null {
  const u = parse(url);
  if (!u) return null;
  const policy = b2cPolicyIn(u);
  const b2clogin = /^([\w-]+)\.b2clogin\.com$/i.exec(u.hostname);
  if (!policy && !b2clogin) return null;
  const segments = u.pathname.split("/").filter(Boolean).map(decodeSegment);
  const first = segments[0] ?? "";
  const tenant = b2clogin ? `${b2clogin[1]}.onmicrosoft.com` : first && !POLICY.test(first) ? first : u.hostname;
  const after = policy ? segments.slice(segments.findIndex((s) => s === policy) + 1) : segments.slice(1);
  return {
    host: u.hostname,
    tenant,
    customDomain: first.toLowerCase() === u.hostname.toLowerCase(),
    policy,
    step: stepOf(after),
    tx: u.searchParams.get("tx"),
  };
}

/** The B2C step a request path names: `SelfAsserted/DisplayControlAction/vbeta/emailVerificationControl/SendCode`. */
function stepOf(segments: readonly string[]): string | null {
  const parts = segments.filter((s) => !/^v(?:beta|\d+(?:\.\d+)?)$/i.test(s) && s !== "api");
  if (!parts.length) return null;
  const [head, ...rest] = parts;
  if (head === undefined) return null;
  const actionAt = rest.findIndex((s) => /^DisplayControlAction$/i.test(s));
  if (actionAt >= 0) {
    const control = rest[actionAt + 1];
    const action = rest[actionAt + 2];
    return [head, [control, action].filter(Boolean).join(" · ")].filter(Boolean).join(" → ");
  }
  return [head, ...rest].join(" → ");
}

/** B2C's `tx` (`StateProperties=<base64url JSON>`) decoded; `null` when it isn't that form. */
export function decodeTx(tx: string): string | null {
  const m = /^StateProperties=([A-Za-z0-9_-]+={0,2})$/.exec(tx.trim());
  if (!m) return null;
  try {
    const b64 = m[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Copying a request

/** Headers whose values are credentials: never copied as they are. */
const SECRET_HEADERS = new Set(["authorization", "proxy-authorization", "cookie"]);
export const REDACTED = "<redacted>";

export function redactHeaders(headers: readonly (readonly [string, string])[]): [string, string][] {
  return headers.map(([name, value]) => [name, SECRET_HEADERS.has(name.toLowerCase()) ? REDACTED : value]);
}

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** A `curl` command that sends the request again, credentials redacted. */
export function curlOf(entry: Pick<NetworkEntry, "method" | "url" | "requestHeaders">, payload: string | null): string {
  const parts = ["curl"];
  if (entry.method !== "GET" || payload) parts.push(`-X ${entry.method}`);
  parts.push(shellQuote(entry.url));
  for (const [name, value] of redactHeaders(entry.requestHeaders)) parts.push(`-H ${shellQuote(`${name}: ${value}`)}`);
  if (payload) parts.push(`--data-raw ${shellQuote(payload)}`);
  return parts.join(" \\\n  ");
}

/** The request as an `.http` file of the HTTP client, credentials redacted. */
export function httpFileOf(
  entry: Pick<NetworkEntry, "method" | "url" | "requestHeaders">,
  payload: string | null,
  title: string,
): string {
  const lines = [`### ${title}`, `${entry.method} ${entry.url}`];
  for (const [name, value] of redactHeaders(entry.requestHeaders)) {
    if (name.toLowerCase() === "traceparent") continue;
    lines.push(`${name}: ${value}`);
  }
  if (payload) lines.push("", payload);
  return `${lines.join("\n")}\n`;
}

/** Headers to send again on Replay: the page's own, without credentials the browser adds itself and a fresh trace. */
export function replayHeaders(headers: readonly (readonly [string, string])[]): [string, string][] {
  return headers
    .filter(([name]) => !["traceparent", "content-length", "host", "cookie"].includes(name.toLowerCase()))
    .map(([n, v]) => [n, v]);
}

// ---------------------------------------------------------------------------
// Filtering the list

export type KindFilter = "all" | "fetch" | "document";

export interface ListFilter {
  query: string;
  kind: KindFilter;
  hideTelemetry: boolean;
}

export function filterEntries<T extends NetworkEntry>(entries: readonly T[], filter: ListFilter, pageUrl: string): T[] {
  const query = filter.query.trim().toLowerCase();
  return entries.filter((e) => {
    if (filter.kind === "fetch" && e.via === "document") return false;
    if (filter.kind === "document" && e.via !== "document") return false;
    if (filter.hideTelemetry && classify(e, pageUrl).kind === "telemetry") return false;
    if (!query) return true;
    return (
      e.url.toLowerCase().includes(query) ||
      e.method.toLowerCase() === query ||
      String(e.status ?? "").startsWith(query) ||
      (e.traceId ?? "").startsWith(query)
    );
  });
}

// ---------------------------------------------------------------------------
// Server logs

export interface SqlCommand {
  ms: number | null;
  text: string;
}

/** EF Core's `Executed DbCommand (12ms) [Parameters=…]` entries, each with the SQL lines under it. */
export function sqlCommands(lines: readonly string[]): SqlCommand[] {
  const out: SqlCommand[] = [];
  let current: SqlCommand | null = null;
  for (const line of lines) {
    const m = /Executed DbCommand \((\d+(?:\.\d+)?)\s*ms\)/i.exec(line);
    if (m) {
      current = { ms: Number(m[1]), text: line.slice(m.index).trim() };
      out.push(current);
    } else if (current && /^\s/.test(line) && line.trim()) {
      current.text += `\n${line.trim()}`;
    } else {
      current = null;
    }
  }
  return out;
}

export interface LogFrame {
  symbol: string;
  path: string;
  /** 1-based, as the stack trace prints it. */
  line: number;
}

export interface LogError {
  message: string;
  frames: LogFrame[];
}

const ERROR_LINE =
  /\bfail:|\[(?:ERR|Error|FTL|Fatal|Critical)\]|\b(?:ERROR|CRITICAL)\b|"Level"\s*:\s*"(?:Error|Fatal|Critical)"|Exception\b/;
const FRAME = /\bat\s+([\w.<>`[\]+, ]+?)(?:\([^)]*\))?\s+in\s+(.+?):line\s+(\d+)/;

/** The first error in a service's log for a request, with the stack frames in project files. */
export function logError(lines: readonly string[]): LogError | null {
  const at = lines.findIndex((l) => ERROR_LINE.test(l));
  if (at < 0) return null;
  const frames: LogFrame[] = [];
  let message = lines[at]!.trim();
  for (const line of lines.slice(at + 1, at + 80)) {
    const frame = FRAME.exec(line);
    if (frame) {
      frames.push({ symbol: frame[1]!.trim(), path: frame[2]!.trim(), line: Number(frame[3]) });
      continue;
    }
    // The exception's own line (`System.InvalidOperationException: …`) follows the log line.
    if (frames.length === 0 && /^\s*[\w.]+(?:Exception|Error):/.test(line)) message = `${message} ${line.trim()}`;
  }
  return { message, frames: frames.slice(0, 8) };
}

/** `Request finished HTTP/1.1 POST … - 500 - 1180.2ms` (or `in 1180.2ms`): the service's own time. */
export function requestFinishedMs(lines: readonly string[]): number | null {
  for (const line of lines) {
    if (!/Request finished/i.test(line)) continue;
    const m = /(?:\bin\s+|-\s*)(\d+(?:\.\d+)?)\s*ms\b/i.exec(line);
    if (m) return Number(m[1]);
  }
  return null;
}

export interface TimeSplit {
  total: number;
  /** Per hop after the first: its own time; the first hop gets what's left. */
  parts: { label: string; ms: number }[];
  sql: number | null;
}

/**
 * How a request's time divides between its hops and SQL: each later hop's `Request finished`
 * time, SQL's summed command times, and the first hop the rest.
 */
export function timeSplit(
  total: number | null,
  hops: readonly { label: string; lines: readonly string[] | null }[],
): TimeSplit | null {
  if (total === null || hops.length < 2) return null;
  const parts: { label: string; ms: number }[] = [];
  let downstream = 0;
  for (const hop of hops.slice(1)) {
    const ms = hop.lines ? requestFinishedMs(hop.lines) : null;
    if (ms === null) return null;
    parts.push({ label: hop.label, ms });
    downstream = Math.max(downstream, ms);
  }
  const sqlMs = hops.flatMap((h) => sqlCommands(h.lines ?? [])).reduce((sum, c) => sum + (c.ms ?? 0), 0);
  parts.unshift({ label: hops[0]!.label, ms: Math.max(0, total - downstream) });
  return { total, parts, sql: sqlMs > 0 ? sqlMs : null };
}

// ---------------------------------------------------------------------------
// Where the request's host is configured

/** Workspace files that configure the hosts an app talks to. */
export const CONFIG_FILES = ["appsettings*.json", "*.tfvars", ".env", ".env.*", "*.env"];

/** A regular expression that finds `host` in configuration (case-insensitive search). */
export function hostPattern(host: string): string {
  return host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A short role for a configuration file: `API`, `BFF`, `Nonprod deploy`, else its folder. */
export function configRole(rel: string): string {
  const path = rel.replace(/\\/g, "/");
  const env = /variables\/([\w-]+)\//i.exec(path)?.[1];
  if (/\.tfvars$/i.test(path)) return env ? `${env[0]!.toUpperCase()}${env.slice(1)} deploy` : "Deploy";
  if (/(?:^|\/)(?:bff|[\w.]*\.web)(?:\/|$)/i.test(path)) return "BFF";
  if (/(?:^|\/)(?:api|[\w.]*\.api)(?:\/|$)/i.test(path)) return "API";
  const parts = path.split("/");
  return parts.length > 1 ? parts[parts.length - 2]! : path;
}

// ---------------------------------------------------------------------------
// The agent's draft

/** The request as a message to the agent: what was sent, what came back, and where it was handled. */
export function agentDraft(
  entry: NetworkEntry,
  opts: { payload: string | null; response: string | null; handledBy: string[]; logs: string[]; question: string },
): string {
  const head = `${entry.method} ${entry.url} → ${entry.status ?? entry.error ?? "pending"}${
    entry.durationMs !== null ? ` · ${Math.round(entry.durationMs)} ms` : ""
  }${entry.traceId ? ` · trace ${entry.traceId}` : ""}`;
  const parts = [opts.question, head];
  if (opts.handledBy.length) parts.push(opts.handledBy.join("\n"));
  const fence = (text: string) => {
    const cut = text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text;
    return `\`\`\`\n${cut}\n\`\`\``;
  };
  if (opts.payload) parts.push(fence(opts.payload));
  if (opts.response) parts.push(fence(opts.response));
  if (opts.logs.length) parts.push(fence(opts.logs.slice(0, 60).join("\n")));
  return parts.join("\n\n");
}

// ---------------------------------------------------------------------------
// Why a remote request took long

/** A remote request this slow gets a "Why it took …" note. */
export const SLOW_REMOTE_MS = 2000;

export interface SlowRemote {
  ms: number;
  /** The remote host the time was spent on. */
  host: string;
  /** Requests to this machine's apps that ran while it waited. */
  local: number;
  /** The page's other requests to the same host. */
  others: number;
}

/**
 * Where a slow remote request's time went: waiting on the remote host, and whether any request
 * reached your own app meanwhile; `null` for a quick one, telemetry or your own app.
 */
export function slowRemote<T extends NetworkEntry>(
  entry: T,
  entries: readonly T[],
  pageUrl: string,
): SlowRemote | null {
  const kind = classify(entry, pageUrl).kind;
  if (kind === "local" || kind === "telemetry" || entry.durationMs === null || entry.durationMs < SLOW_REMOTE_MS)
    return null;
  const host = parse(entry.url)?.hostname ?? "";
  const from = entry.startedMs;
  const to = from + entry.durationMs;
  let local = 0;
  let others = 0;
  for (const e of entries) {
    if (e.id === entry.id) continue;
    if (parse(e.url)?.hostname === host) others++;
    else if (classify(e, pageUrl).kind === "local" && e.startedMs >= from && e.startedMs < to) local++;
  }
  return { ms: entry.durationMs, host, local, others };
}
