/**
 * The Application Insights queries of the map, the rewind and the band's requests, and what their
 * answers say. Each read is one bounded aggregate (a time window and a `take`), never a query per
 * tick. Pure: the pages run them through `azure.query`.
 */
import type { AzTable } from "@/platform/ipc";

/** The window the map and the rewind look at: the last 24 hours, so a quiet night still shows a day. */
export const DAY_MINUTES = 24 * 60;
/** One step of the rewind. */
export const BUCKET_MINUTES = 5;
/** Dependencies are summed per hour on the rewind: edges change slowly, and it keeps the answer small. */
export const EDGE_BUCKET_MINUTES = 60;
/** The most rows the map's answer has; the rest is the least busy. */
export const MAP_ROWS = 400;
/** The most requests the band lists. */
export const REQUEST_ROWS = 200;

/** A string as KQL reads it back. */
export const kqlString = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** A request answered with 500 or more, or a message that was not processed. */
const FAILED_REQUEST =
  'countif(toint(resultCode) >= 500 or (tostring(success) =~ "false" and toint(resultCode) < 100))';

/**
 * Who calls whom over the last day: each dependency with the role that answered it (by the request
 * whose parent it is), the requests no dependency of ours made (from outside, or a message), and
 * each role's requests.
 */
export const MAP_QUERY = `let since = ago(24h);
let reqs = requests | where timestamp > since;
let deps = dependencies | where timestamp > since and type != "InProc";
let called = reqs | where isnotempty(operation_ParentId) | project pid = operation_ParentId, callee = cloud_RoleName;
union
  (deps
   | join kind=leftouter called on $left.id == $right.pid
   | summarize n = count(), failed = countif(tostring(success) =~ "false"), p95 = percentile(duration, 95), last_at = max(timestamp)
       by caller = cloud_RoleName, callee, target, type
   | extend part = "dep"),
  (reqs
   | join kind=leftanti (deps | project operation_ParentId = id) on operation_ParentId
   | extend caller = iff(resultCode == "0" or name startswith "ServiceBus" or name startswith "process ", "message", "outside")
   | summarize n = count(), failed = ${FAILED_REQUEST}, p95 = percentile(duration, 95), last_at = max(timestamp)
       by caller, callee = cloud_RoleName
   | extend part = "entry"),
  (reqs
   | summarize n = count(), failed = ${FAILED_REQUEST}, p95 = percentile(duration, 95), last_at = max(timestamp)
       by callee = cloud_RoleName
   | extend part = "role")
| project part, caller, callee, target, type, n, failed, p95, last_at
| order by n desc
| take ${MAP_ROWS}`;

/** Each role's requests per 5 minutes and each dependency per hour, over the last day. */
export const REWIND_QUERY = `let since = ago(24h);
union
  (requests | where timestamp > since
   | summarize n = count(), failed = ${FAILED_REQUEST}, p95 = percentile(duration, 95)
       by t = bin(timestamp, ${BUCKET_MINUTES}m), role = cloud_RoleName
   | extend part = "role"),
  (dependencies | where timestamp > since and type != "InProc"
   | summarize n = count(), failed = countif(tostring(success) =~ "false"), p95 = percentile(duration, 95)
       by t = bin(timestamp, ${EDGE_BUCKET_MINUTES}m), role = cloud_RoleName, target
   | extend part = "dep")
| project part, t, role, target, n, failed, p95
| take 8000`;

/** The newest requests of `roles` over the last day, with the role of the dependency that sent each. */
export function requestsQuery(roles: readonly string[]): string {
  const filter = roles.length ? `| where cloud_RoleName in~ (${roles.map(kqlString).join(", ")})` : "";
  return `let recent = requests
| where timestamp > ago(24h)
${filter}
| top ${REQUEST_ROWS} by timestamp desc
| project timestamp, name, resultCode, duration, success, operation_Id, operation_ParentId, role = cloud_RoleName,
    instance = cloud_RoleInstance, version = application_Version, client = client_Type;
let parents = recent | project operation_ParentId;
recent
| join kind=leftouter (dependencies | where timestamp > ago(24h) and id in (parents)
    | project operation_ParentId = id, sender = cloud_RoleName) on operation_ParentId
| project-away operation_ParentId1
| order by timestamp desc`;
}

/** The endpoints of `roles` people and tests called over the last day, the busiest first. */
export function endpointsQuery(roles: readonly string[]): string {
  const filter = roles.length ? `| where cloud_RoleName in~ (${roles.map(kqlString).join(", ")})` : "";
  return `requests
| where timestamp > ago(24h)
${filter}
| where resultCode != "0" and name !startswith "ServiceBus" and name !startswith "process "
| summarize n = count(), failed = ${FAILED_REQUEST}, example = take_any(url) by name, role = cloud_RoleName
| order by n desc
| take 30`;
}

/** The cells of a row by column name. */
export function recordsOf(table: AzTable): ((column: string) => string)[] {
  const at = new Map(table.columns.map((c, i) => [c.name, i]));
  return table.rows.map((row) => (column: string) => {
    const i = at.get(column);
    return i === undefined ? "" : (row[i] ?? "");
  });
}

const num = (text: string): number => {
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
};

export type MapPart = "dep" | "entry" | "role";

export interface MapRow {
  part: MapPart;
  /** The role that called; for an entry, `outside` or `message`. */
  caller: string;
  /** The role that answered, where one of ours did. */
  callee: string;
  target: string;
  type: string;
  calls: number;
  failed: number;
  p95: number;
  /** When it last happened. */
  last: string;
}

export function parseMap(table: AzTable): MapRow[] {
  return recordsOf(table).flatMap((r): MapRow[] => {
    const part = r("part");
    if (part !== "dep" && part !== "entry" && part !== "role") return [];
    return [
      {
        part,
        caller: r("caller"),
        callee: r("callee"),
        target: r("target"),
        type: r("type"),
        calls: num(r("n")),
        failed: num(r("failed")),
        p95: num(r("p95")),
        last: r("last_at"),
      },
    ];
  });
}

export interface RewindRow {
  part: "role" | "dep";
  /** The start of its bucket, in ms. */
  t: number;
  role: string;
  target: string;
  calls: number;
  failed: number;
  p95: number;
}

export function parseRewind(table: AzTable): RewindRow[] {
  return recordsOf(table).flatMap((r): RewindRow[] => {
    const part = r("part");
    const t = Date.parse(r("t"));
    if ((part !== "role" && part !== "dep") || Number.isNaN(t)) return [];
    return [
      {
        part,
        t,
        role: r("role"),
        target: r("target"),
        calls: num(r("n")),
        failed: num(r("failed")),
        p95: num(r("p95")),
      },
    ];
  });
}

export interface RequestRow {
  at: string;
  name: string;
  code: string;
  ms: number;
  failed: boolean;
  operationId: string;
  role: string;
  /** The replica, which names its revision. */
  instance: string;
  version: string;
  /** The role whose call it answered; empty when it came from outside. */
  sender: string;
  client: string;
}

export function parseRequests(table: AzTable): RequestRow[] {
  return recordsOf(table).map((r) => {
    const code = r("resultCode");
    const n = Number(code);
    return {
      at: r("timestamp"),
      name: r("name"),
      code,
      ms: num(r("duration")),
      // As FAILED_REQUEST counts them: a 4xx is the caller's, not a failure of the app.
      failed: n >= 500 || (r("success").toLowerCase() === "false" && !(n >= 100)),
      operationId: r("operation_Id"),
      role: r("role"),
      instance: r("instance"),
      version: r("version"),
      sender: r("sender"),
      client: r("client"),
    };
  });
}

export interface EndpointRow {
  name: string;
  role: string;
  calls: number;
  failed: number;
  /** One URL it was called at, as Application Insights kept it. */
  sample: string;
}

export function parseEndpoints(table: AzTable): EndpointRow[] {
  return recordsOf(table).map((r) => ({
    name: r("name"),
    role: r("role"),
    calls: num(r("n")),
    failed: num(r("failed")),
    sample: r("example"),
  }));
}
