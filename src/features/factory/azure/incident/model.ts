/**
 * Incident mode's pure parts: the one clock (every source merged into one timeline, bucketed when it
 * gets dense), failed requests a minute out of Application Insights, where the incident stands, and
 * the Markdown write-up made from all of it. Times come in as arguments, so all of it is testable.
 */
import { tx as txNow } from "@/platform/i18n";
import type {
  AdoRun,
  AzActivity,
  AzAppSummary,
  AzConfigChange,
  AzFiredAlert,
  AzTable,
  Incident,
  IncidentHold,
} from "@/platform/ipc";
import { revisionState, runState, type AzState } from "../parts/Mark";
import type { AzureRoute } from "../store";
import { msOf } from "../timeline";

type Tx = typeof txNow;

const MINUTE = 60_000;
/** The timeline starts this long before the incident, to show what led up to it. */
export const LOOKBACK_MS = 30 * MINUTE;
/** The chart has at most this many bars: the bin grows with the incident. */
export const MOST_BARS = 120;
/** Rows the timeline lists before it buckets events. */
export const MOST_ROWS = 80;

// The window and the bins

export interface Span {
  from: number;
  to: number;
}

/** From a while before the incident started to its end, or now. */
export function incidentSpan(incident: Pick<Incident, "startedAt" | "resolvedAt">, now: number): Span {
  const start = msOf(incident.startedAt) ?? now;
  const end = msOf(incident.resolvedAt) ?? now;
  return { from: start - LOOKBACK_MS, to: Math.max(end, start) };
}

const BINS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 1440] as const;

/** Minutes a bar stands for, so that the span takes at most `MOST_BARS` of them. */
export function binMinutes(span: Span): number {
  const minutes = Math.max(1, Math.ceil((span.to - span.from) / MINUTE));
  return BINS.find((b) => minutes / b <= MOST_BARS) ?? BINS[BINS.length - 1]!;
}

/** A string literal of Kusto. */
const kql = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Requests and those answered with 500 or more, a bin at a time, over `span`; of one app if given. */
export function seriesQuery(span: Span, bin: number, app: string | null): string {
  const lines = [
    "requests",
    `| where timestamp between (datetime(${new Date(span.from).toISOString()}) .. datetime(${new Date(span.to).toISOString()}))`,
    ...(app ? [`| where cloud_RoleName =~ ${kql(app)}`] : []),
    `| summarize requests = count(), failed = countif(toint(resultCode) >= 500) by t = bin(timestamp, ${bin}m)`,
    "| order by t asc",
    "| take 2000",
  ];
  return lines.join("\n");
}

/** The minutes back from `now` that a query of `span` must look. */
export const queryMinutes = (span: Span, now: number): number => Math.max(1, Math.ceil((now - span.from) / MINUTE) + 1);

export interface Bar {
  /** The bin's start, in ms. */
  t: number;
  requests: number;
  failed: number;
  /** The bin is not over yet. */
  partial: boolean;
}

/** One bar per bin over `span`, zero where Application Insights had nothing. */
export function barsOf(table: AzTable | null, span: Span, bin: number, now: number): Bar[] {
  const width = bin * MINUTE;
  const col = (name: string) => table?.columns.findIndex((c) => c.name === name) ?? -1;
  const [ti, ri, fi] = [col("t"), col("requests"), col("failed")];
  const found = new Map<number, { requests: number; failed: number }>();
  for (const row of table?.rows ?? []) {
    const t = msOf(row[ti]);
    if (t === null) continue;
    const key = Math.floor(t / width) * width;
    const was = found.get(key) ?? { requests: 0, failed: 0 };
    found.set(key, {
      requests: was.requests + (Number(row[ri]) || 0),
      failed: was.failed + (Number(row[fi]) || 0),
    });
  }
  const out: Bar[] = [];
  const first = Math.floor(span.from / width) * width;
  for (let t = first; t <= span.to && out.length < MOST_BARS * 2; t += width) {
    const got = found.get(t) ?? { requests: 0, failed: 0 };
    out.push({ t, ...got, partial: t + width > now });
  }
  return out;
}

export interface Impact {
  failed: number;
  requests: number;
  /** The first bin with a failure since the incident's lookback began; `null` for none. */
  since: number | null;
  /** Of the requests before the incident started. */
  before: number;
  /** Of the requests since it started. */
  during: number;
  /** The most failures in one bin. */
  peak: number;
}

/** What failed, from the bars: totals since the incident started and the share before it. */
export function impactOf(bars: readonly Bar[], startedAt: number): Impact {
  let [failed, requests, beforeFailed, beforeRequests, peak] = [0, 0, 0, 0, 0];
  let since: number | null = null;
  for (const b of bars) {
    if (b.failed > 0 && since === null) since = b.t;
    peak = Math.max(peak, b.failed);
    if (b.t < startedAt) {
      beforeFailed += b.failed;
      beforeRequests += b.requests;
    } else {
      failed += b.failed;
      requests += b.requests;
    }
  }
  return {
    failed,
    requests,
    since,
    before: beforeRequests ? beforeFailed / beforeRequests : 0,
    during: requests ? failed / requests : 0,
    peak,
  };
}

/** How long the last bins have had no failure; `null` while the last complete bin still has one. */
export function quietFor(bars: readonly Bar[], now: number): number | null {
  const done = bars.filter((b) => !b.partial);
  if (!done.some((b) => b.failed > 0)) return null;
  let i = done.length - 1;
  while (i >= 0 && done[i]!.failed === 0) i--;
  if (i === done.length - 1) return null;
  const lastFailure = done[i]!;
  const width = done.length > 1 ? done[1]!.t - done[0]!.t : MINUTE;
  return Math.max(0, now - (lastFailure.t + width));
}

/** No new failure for this long, and the incident is being watched rather than open. */
export const CALM_MS = 10 * MINUTE;

export type IncidentPhase = "open" | "watching" | "resolved";

export function phaseOfIncident(
  incident: Pick<Incident, "resolvedAt">,
  bars: readonly Bar[],
  now: number,
): IncidentPhase {
  if (incident.resolvedAt) return "resolved";
  const quiet = quietFor(bars, now);
  return quiet !== null && quiet > 0 ? "watching" : "open";
}

export const PHASE_STATE: Readonly<Record<IncidentPhase, AzState>> = {
  open: "failing",
  watching: "watch",
  resolved: "healthy",
};

// The timeline

export type TimelineKind = "alert" | "deploy" | "run" | "config" | "change" | "note" | "incident" | "action" | "hold";

/** Kinds in the order the filter lists them. */
export const TIMELINE_KINDS: readonly TimelineKind[] = [
  "alert",
  "deploy",
  "run",
  "config",
  "change",
  "note",
  "action",
  "hold",
  "incident",
];

export interface TimelineEvent {
  key: string;
  at: number;
  kind: TimelineKind;
  state: AzState;
  title: string;
  detail: string | null;
  /** Who wrote a note: `person` or a team role. */
  who: string | null;
  /** Where it opens in the Azure view. */
  to: AzureRoute | null;
  /** The Azure DevOps run it is. */
  run: number | null;
}

export interface TimelineSources {
  incident: Incident;
  alerts?: readonly AzFiredAlert[] | null;
  /** The environment's container apps, with their active revisions. */
  apps?: readonly AzAppSummary[] | null;
  runs?: readonly AdoRun[] | null;
  activity?: readonly AzActivity[] | null;
  config?: readonly AzConfigChange[] | null;
}

const ev = (e: Partial<TimelineEvent> & Pick<TimelineEvent, "key" | "at" | "kind" | "title">): TimelineEvent => ({
  state: "notYet",
  detail: null,
  who: null,
  to: null,
  run: null,
  ...e,
});

/** `acrx.azurecr.io/shop-api@sha256:4e1c…` → `shop-api@sha256:4e1c9d0`. */
export function shortImage(image: string): string {
  const last = image.split("/").pop() ?? image;
  const at = last.indexOf("@sha256:");
  return at >= 0 ? last.slice(0, at + 15) : last;
}

const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();

/** Every source on one clock, oldest first. What the incident itself records is always in it. */
export function mergeTimeline(s: TimelineSources, span: Span, tx: Tx = txNow): TimelineEvent[] {
  const { incident } = s;
  const env = incident.env;
  const inSpan = (at: number | null): at is number => at !== null && at >= span.from && at <= span.to + MINUTE;
  const out: TimelineEvent[] = [];

  for (const a of s.alerts ?? []) {
    const at = msOf(a.startedAt);
    if (!inSpan(at) || (a.environment !== null && a.environment !== env)) continue;
    const name = a.name;
    const resolved = lower(a.condition) === "resolved";
    out.push(
      ev({
        key: `alert:${a.id}`,
        at,
        kind: "alert",
        state: resolved ? "watch" : "failing",
        title: resolved ? tx`${name} fired (resolved now)` : tx`${name} fired`,
        detail: [a.severity, a.target].filter(Boolean).join(" · ") || null,
        to: { tab: "alerts" },
      }),
    );
  }

  for (const app of s.apps ?? []) {
    for (const r of app.revisions) {
      const at = msOf(r.createdTime);
      if (!inSpan(at)) continue;
      const revision = r.name;
      const role = app.role;
      const weight = r.trafficWeight;
      out.push(
        ev({
          key: `revision:${r.name}`,
          at,
          kind: "deploy",
          state: revisionState(r),
          title: tx`${revision} of ${role} created`,
          detail: [tx`${weight}% of traffic now`, r.image ? shortImage(r.image) : ""].filter(Boolean).join(" · "),
          to: { page: "app", env, name: app.name },
        }),
      );
    }
  }

  for (const run of s.runs ?? []) {
    const at = msOf(run.finishedAt) ?? msOf(run.startedAt) ?? msOf(run.queuedAt);
    if (!inSpan(at)) continue;
    const number = run.number;
    const pipeline = run.definitionName;
    out.push(
      ev({
        key: `run:${run.id}`,
        at,
        kind: "run",
        state: runState(run),
        title: tx`Run ${number} of ${pipeline}`,
        detail: run.sourceBranch.replace(/^refs\/heads\//, "") || null,
        run: run.id,
      }),
    );
  }

  // The activity log says Started, Accepted and Succeeded for one change: the outcome is enough.
  const seen = new Set<string>();
  for (const a of s.activity ?? []) {
    const at = msOf(a.at);
    const status = lower(a.status);
    if (!inSpan(at) || !(status === "succeeded" || status === "failed")) continue;
    const key = `activity:${Math.floor(at / 1000)}:${a.operation}:${a.resource}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const operation = a.operation;
    out.push(
      ev({
        key,
        at,
        kind: "change",
        state: status === "failed" ? "failing" : "healthy",
        title: operation,
        detail: a.resource || null,
      }),
    );
  }

  for (const c of s.config ?? []) {
    const at = msOf(c.at);
    if (!inSpan(at)) continue;
    const key = c.label ? `${c.key} (${c.label})` : c.key;
    let detail: string;
    if (c.masked) detail = tx("Value hidden: it looks secret");
    else if (c.keyVaultRef) {
      const uri = c.keyVaultRef;
      detail = tx`Key Vault reference ${uri}`;
    } else if (c.value === null) detail = tx("No value: deleted or unset");
    else if (c.value === "") detail = tx("Set to an empty value");
    else detail = c.value;
    out.push(
      ev({
        key: `config:${c.at}:${c.key}:${c.label ?? ""}`,
        at,
        kind: "config",
        state: c.value === "" ? "watch" : "notYet",
        title: tx`${key} changed`,
        detail,
        to: { page: "config", env, name: c.key },
      }),
    );
  }

  const started = msOf(incident.startedAt);
  if (started !== null)
    out.push(
      ev({ key: "incident:start", at: started, kind: "incident", state: "failing", title: tx("Incident started") }),
    );
  const resolved = msOf(incident.resolvedAt);
  if (resolved !== null)
    out.push(
      ev({
        key: "incident:resolved",
        at: resolved,
        kind: "incident",
        state: "healthy",
        title: tx("Incident resolved"),
      }),
    );
  for (const n of incident.notes ?? []) {
    const at = msOf(n.at);
    if (at !== null) out.push(ev({ key: `note:${n.id}`, at, kind: "note", title: n.text, who: n.who }));
  }
  for (const a of incident.actions ?? []) {
    const at = msOf(a.doneAt);
    const title = a.title;
    if (at !== null)
      out.push(
        ev({ key: `action:${a.id}`, at, kind: "action", state: "healthy", title: tx`Done: ${title}`, who: a.owner }),
      );
  }
  for (const h of incident.holds ?? []) {
    const what = h.what;
    const since = msOf(h.since);
    if (since !== null)
      out.push(
        ev({ key: `hold:${h.id}`, at: since, kind: "hold", state: "waits", title: tx`Held: ${what}`, who: h.by }),
      );
    const released = msOf(h.releasedAt);
    if (released !== null)
      out.push(
        ev({
          key: `release:${h.id}`,
          at: released,
          kind: "hold",
          state: "notYet",
          title: tx`Released: ${what}`,
          who: h.by,
        }),
      );
  }
  return out.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

/** Events of these kinds are never folded together: each says something of its own. */
const NEVER_FOLDED: ReadonlySet<TimelineKind> = new Set(["note", "incident", "action", "hold", "alert"]);

export type TimelineRow =
  | { kind: "one"; event: TimelineEvent }
  | { kind: "many"; key: string; of: TimelineKind; events: TimelineEvent[]; from: number; to: number };

const BUCKETS_MIN = [1, 5, 15, 60, 240, 1440] as const;

function rowsAt(events: readonly TimelineEvent[], bucketMs: number): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let run: TimelineEvent[] = [];
  const flush = () => {
    if (run.length >= 3) {
      const first = run[0]!;
      rows.push({
        kind: "many",
        key: `many:${first.kind}:${first.key}`,
        of: first.kind,
        events: run,
        from: first.at,
        to: run[run.length - 1]!.at,
      });
    } else for (const event of run) rows.push({ kind: "one", event });
    run = [];
  };
  for (const e of events) {
    const head = run[0];
    const fits =
      head !== undefined &&
      !NEVER_FOLDED.has(e.kind) &&
      e.kind === head.kind &&
      Math.floor(e.at / bucketMs) === Math.floor(head.at / bucketMs);
    if (!fits) flush();
    if (NEVER_FOLDED.has(e.kind)) rows.push({ kind: "one", event: e });
    else run.push(e);
  }
  flush();
  return rows;
}

/**
 * The timeline as rows: one per event while there are at most `most`; beyond that, runs of three or
 * more events of one kind in the same bucket fold into one row, the bucket growing until it fits.
 */
export function timelineRows(events: readonly TimelineEvent[], most = MOST_ROWS): TimelineRow[] {
  if (events.length <= most) return events.map((event) => ({ kind: "one", event }));
  let rows: TimelineRow[] = [];
  for (const minutes of BUCKETS_MIN) {
    rows = rowsAt(events, minutes * MINUTE);
    if (rows.length <= most) break;
  }
  return rows;
}

/** How many events of each kind there are. */
export function kindCounts(events: readonly TimelineEvent[]): Map<TimelineKind, number> {
  const counts = new Map<TimelineKind, number>();
  for (const e of events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  return counts;
}

/** The events that fall into each bar, for the pins on the chart. */
export function eventsByBar(events: readonly TimelineEvent[], bars: readonly Bar[]): Map<number, TimelineEvent[]> {
  const out = new Map<number, TimelineEvent[]>();
  if (bars.length === 0) return out;
  const width = bars.length > 1 ? bars[1]!.t - bars[0]!.t : MINUTE;
  for (const e of events) {
    const i = Math.floor((e.at - bars[0]!.t) / width);
    if (i < 0 || i >= bars.length) continue;
    const list = out.get(i) ?? [];
    list.push(e);
    out.set(i, list);
  }
  return out;
}

// Owners and holds

/** Who can own an action or lead: the person who directs the board, and the team. */
export const OWNERS = ["person", "lead", "builder", "tester", "reviewer", "committer"] as const;
export type Owner = (typeof OWNERS)[number];

const OWNER_NAMES: Readonly<Record<Owner, string>> = {
  person: "You",
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  reviewer: "Reviewer",
  committer: "Committer",
};

export const isOwner = (who: string | null | undefined): who is Owner => OWNERS.includes(who as Owner);

/** "You", "Builder": translated. */
export const ownerName = (who: string | null | undefined, tx: Tx = txNow): string =>
  isOwner(who) ? tx(OWNER_NAMES[who]) : (who ?? "");

/** The holds that are on now, of incidents that are open. */
export function activeHolds(incidents: readonly Incident[]): { incident: Incident; hold: IncidentHold }[] {
  return incidents
    .filter((i) => !i.resolvedAt)
    .flatMap((incident) => (incident.holds ?? []).filter((h) => !h.releasedAt).map((hold) => ({ incident, hold })));
}

/** A short unique id for a note, an action or a hold. */
export const newEntryId = (now: number): string => `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// The write-up

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-26 10:55" in the machine's time zone. */
export function stampLocal(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "UTC+01:00" of the machine at `ms`. */
export function zoneOf(ms: number): string {
  const offset = -new Date(ms).getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The timeline lines a write-up lists at most; the rest are counted. */
const WRITE_UP_EVENTS = 60;

export interface WriteUpOptions {
  envLabel: string;
  now: number;
  /** How a time is written; `stampLocal` by default. */
  stamp?: (ms: number) => string;
  /** The time zone the stamps are in, said once. */
  zone?: string;
  impact?: Impact | null;
}

const line = (text: string) => text.replace(/\s+/g, " ").trim();

/** The post-incident write-up, in Markdown, from the incident and its timeline. */
export function renderWriteUp(
  incident: Incident,
  events: readonly TimelineEvent[],
  options: WriteUpOptions,
  tx: Tx = txNow,
): string {
  const stamp = options.stamp ?? stampLocal;
  const started = msOf(incident.startedAt) ?? options.now;
  const resolved = msOf(incident.resolvedAt);
  const end = resolved ?? options.now;
  const minutes = Math.max(0, Math.round((end - started) / MINUTE));
  const env = options.envLabel;
  const lead = ownerName(incident.lead, tx);
  const severity = incident.severity;
  const app = incident.app;
  const out: string[] = [`# ${line(incident.title)}`, ""];

  const facts = [
    tx`Environment: ${env}`,
    severity ? tx`Severity: ${severity}` : null,
    app ? tx`App: ${app}` : null,
    tx`Led by: ${lead}`,
    tx`Started: ${stamp(started)}`,
    resolved !== null
      ? tx`Resolved: ${stamp(resolved)} (open for ${minutes} min)`
      : tx`Still open (for ${minutes} min so far)`,
  ];
  for (const f of facts) if (f) out.push(`- ${f}`);
  if (options.zone) out.push("", tx`Times are in ${options.zone}.`);

  out.push("", `## ${tx("Impact")}`, "");
  const impact = options.impact;
  if (impact && (impact.failed > 0 || impact.requests > 0)) {
    const failed = impact.failed;
    const requests = impact.requests;
    const during = (impact.during * 100).toFixed(1);
    const before = (impact.before * 100).toFixed(1);
    out.push(
      tx`${failed} of ${requests} requests failed with 500 or more since it started (${during}%, against ${before}% before).`,
    );
    if (impact.since !== null) out.push("", tx`The first failure in the timeline was at ${stamp(impact.since)}.`);
  } else out.push(tx("Application Insights recorded no requests for this time."));

  out.push("", `## ${tx("What happened")}`, "");
  const shown = events.filter((e) => e.kind !== "note").slice(0, WRITE_UP_EVENTS);
  if (!shown.length) out.push(tx("Nothing was recorded."));
  for (const e of shown) out.push(`- ${stamp(e.at)} ${line(e.title)}${e.detail ? ` — ${line(e.detail)}` : ""}`);
  const more = events.filter((e) => e.kind !== "note").length - shown.length;
  if (more > 0) out.push(tx`- … and ${more} more in the timeline`);

  out.push("", `## ${tx("Cause")}`, "", tx("To be written: what caused it, and why it was not caught before."));

  out.push("", `## ${tx("Actions")}`, "");
  if (!incident.actions?.length) out.push(tx("None."));
  for (const a of incident.actions ?? []) {
    const done = msOf(a.doneAt);
    const who = ownerName(a.owner, tx);
    const when = done !== null ? tx`, done ${stamp(done)}` : "";
    out.push(`- [${done !== null ? "x" : " "}] ${line(a.title)} (${who}${when})`);
  }

  if (incident.holds?.length) {
    out.push("", `## ${tx("Holds")}`, "");
    for (const h of incident.holds ?? []) {
      const released = msOf(h.releasedAt);
      const since = stamp(msOf(h.since) ?? started);
      out.push(
        released !== null
          ? tx`- ${line(h.what)}: held from ${since} to ${stamp(released)}`
          : tx`- ${line(h.what)}: held since ${since}`,
      );
    }
  }

  if (incident.notes?.length) {
    out.push("", `## ${tx("Log")}`, "");
    for (const n of incident.notes ?? []) {
      const at = msOf(n.at);
      out.push(`- ${at !== null ? stamp(at) : ""} ${ownerName(n.who, tx)}: ${line(n.text)}`);
    }
  }

  const open = (incident.actions ?? []).filter((a) => !a.doneAt);
  out.push("", `## ${tx("Follow-ups")}`, "");
  if (!open.length) out.push(tx("None yet."));
  for (const a of open) out.push(`- ${line(a.title)} (${ownerName(a.owner, tx)})`);
  return `${out.join("\n")}\n`;
}

/** "1.2k", "3.4M": a count compact enough for a chart or a badge. */
export function compact(n: number): string {
  if (n < 1000) return String(Math.round(n));
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
