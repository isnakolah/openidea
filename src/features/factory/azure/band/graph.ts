/**
 * The system map as a graph: the environment's container apps and the services they call, from
 * Application Insights dependencies (role → role or target, with calls, failures and p95), laid out
 * left to right in the order requests flow. Services this sign-in cannot read (a shared Service Bus,
 * a registry in another subscription) are drawn from their traces and images, and say so. Pure.
 */
import type { AzAppSummary, AzEnvOverview, AzResource, AzResourceKind } from "@/platform/ipc";
import { appState, FAILING_SHARE, SLOW_P95_MS, WATCH_SHARE, worst, type AzState } from "../parts/Mark";
import type { MapRow } from "./kql";

export type NodeKind =
  | "outside"
  | "app"
  | "role"
  | "serviceBus"
  | "postgres"
  | "redis"
  | "appConfiguration"
  | "keyVault"
  | "storage"
  | "registry"
  | "http"
  | "more";

export interface MapNode {
  id: string;
  kind: NodeKind;
  /** As the box says it: `api`, `sbns-shared-d-eus`, `Postgres`… */
  name: string;
  /** What it is beside its name: an entity, a database, a host. */
  detail: string | null;
  /** The container app it is, for an app. */
  app: AzAppSummary | null;
  /** Its name in Application Insights (`cloud_RoleName`), for an app or a role. */
  role: string | null;
  /** The resource of the environment it is; `null` when it is not in the project's resource groups. */
  resource: AzResource | null;
  /** It is a service of the environment's own; `false` for what is known from traces or images only. */
  readable: boolean;
  /** Requests it answered (an app) or calls made to it (a service), over the window. */
  calls: number;
  failed: number;
  p95: number;
  /** When it was last called; empty when it was not. */
  last: string;
  state: AzState;
  /** For "N more": how many it stands for. */
  folded: number;
  column: number;
  x: number;
  y: number;
}

export interface MapEdge {
  id: string;
  from: string;
  to: string;
  calls: number;
  failed: number;
  p95: number;
  /** Through Service Bus: nobody waits for the answer. */
  async: boolean;
  /** Messages go both ways (sent and received). */
  both: boolean;
  /** An image pulled from a registry, not a call. */
  image: boolean;
  state: AzState;
}

export interface MapGraph {
  nodes: MapNode[];
  edges: MapEdge[];
  width: number;
  height: number;
  /** How many services were folded into "N more". */
  folded: number;
  /** Requests the apps answered over the window: 0 is a quiet day. */
  requests: number;
  /** By role name and by target, lower-case: the node that stands for it, after folding. */
  roleIds: Readonly<Record<string, string>>;
  targetIds: Readonly<Record<string, string>>;
}

export const NODE_W = 168;
export const NODE_H = 44;
const COL_W = 224;
const ROW_H = 60;
const PAD = 12;
/** The most boxes on a map; the least called services beyond it fold into one. */
export const MAX_NODES = 16;
/** The most apps drawn one by one. */
const MAX_APPS = 10;

const lower = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** A share of failures and a p95 as a state; nothing called is nothing wrong. */
export function shareState(calls: number, failed: number, p95 = 0): AzState {
  if (!(calls > 0)) return "healthy";
  const share = failed / calls;
  if (share >= FAILING_SHARE) return "failing";
  if (share >= WATCH_SHARE || p95 >= SLOW_P95_MS) return "watch";
  return "healthy";
}

export interface Target {
  kind: Exclude<NodeKind, "outside" | "app" | "role" | "more">;
  /** The node it is, as a key: one per namespace, server or host. */
  key: string;
  /** The host's first label. */
  name: string;
  host: string;
  detail: string | null;
}

/** What a dependency's target is: `sbns-x.servicebus.windows.net/sbt-a/Subscriptions/s`, `psql-x.postgres.database.azure.com | ordersdb`. */
export function classifyTarget(target: string, type: string): Target {
  const raw = target.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const cut = raw.search(/[/|]/);
  const host = lower(cut < 0 ? raw : raw.slice(0, cut)).replace(/:\d+$/, "");
  const rest = cut < 0 ? "" : raw.slice(cut + 1).trim();
  const name = host.split(".")[0] || host || raw;
  const t = lower(type);
  const of = (kind: Target["kind"], detail: string | null = null): Target => ({
    kind,
    key: `${kind}:${kind === "http" ? host : name}`,
    name,
    host,
    detail,
  });
  if (host.endsWith("servicebus.windows.net") || t.includes("service bus"))
    return of("serviceBus", rest.split("/")[0] || null);
  if (host.includes(".postgres.database.azure.com") || t.includes("postgres"))
    return of("postgres", rest.replace(/^\|/, "").trim() || null);
  if (host.includes("redis") || t.includes("redis")) return of("redis");
  if (host.endsWith(".azconfig.io")) return of("appConfiguration");
  if (host.endsWith(".vault.azure.net")) return of("keyVault");
  if (host.endsWith(".core.windows.net")) return of("storage", host.split(".")[1] ?? null);
  if (host.endsWith(".azurecr.io")) return of("registry");
  return of("http");
}

/**
 * Calls that are not another service: SDK spans inside the app (`InProc | …`), the local identity
 * endpoint, the telemetry upload itself, and bare addresses (a Redis cluster's shards, which the
 * cache's own name already stands for).
 */
export function isNoise(target: string, type: string): boolean {
  if (lower(type).startsWith("inproc")) return true;
  const host = lower(
    target
      .trim()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
      .split(/[/|]/)[0],
  ).replace(/:\d+$/, "");
  if (!host || host === "localhost" || host.endsWith(".applicationinsights.azure.com")) return true;
  if (host.endsWith(".monitor.azure.com") || host === "169.254.169.254") return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[?[0-9a-f:]+\]?$/.test(host);
}

/** The container app a role name stands for: the same name, or one ending in the other. */
export function appOfRole(role: string, apps: readonly AzAppSummary[]): AzAppSummary | undefined {
  const r = lower(role);
  if (!r) return undefined;
  return (
    apps.find((a) => lower(a.name) === r) ??
    apps.find((a) => r.endsWith(`-${lower(a.name)}`) || lower(a.name).endsWith(`-${r}`))
  );
}

/** The container app a host is: its ingress name, as in `ca-x-api.internal.….azurecontainerapps.io`. */
function appOfHost(host: string, apps: readonly AzAppSummary[]): AzAppSummary | undefined {
  return apps.find((a) => {
    const fqdn = lower(a.fqdn);
    return (fqdn && host === fqdn) || host === lower(a.name) || host.startsWith(`${lower(a.name)}.`);
  });
}

const RESOURCE_KIND: Partial<Record<NodeKind, AzResourceKind>> = {
  serviceBus: "serviceBus",
  postgres: "postgres",
  redis: "redis",
  appConfiguration: "appConfiguration",
  keyVault: "keyVault",
  storage: "storage",
  registry: "registry",
};

const RANK_KIND: Readonly<Record<NodeKind, number>> = {
  outside: 0,
  registry: 0,
  app: 1,
  role: 1,
  serviceBus: 2,
  postgres: 2,
  redis: 2,
  appConfiguration: 2,
  keyVault: 2,
  storage: 2,
  http: 2,
  more: 2,
};

export interface GraphInput {
  rows: readonly MapRow[];
  env: Pick<AzEnvOverview, "apps" | "resources" | "health">;
  /** Registries the settings name: readable even outside the environment's groups. */
  registries?: readonly string[];
  maxNodes?: number;
}

interface Totals {
  calls: number;
  failed: number;
  p95: number;
  last: string;
}

const add = (into: Totals, row: Totals) => {
  into.calls += row.calls;
  into.failed += row.failed;
  into.p95 = Math.max(into.p95, row.p95);
  if (row.last > into.last) into.last = row.last;
};

/** The image's registry host, for `acr.azurecr.io/repo@sha256:…`. */
const registryOfImage = (image: string): string | null => {
  const host = lower(image.split("/")[0]);
  return host.endsWith(".azurecr.io") ? host : null;
};

export function buildGraph({ rows, env, registries = [], maxNodes = MAX_NODES }: GraphInput): MapGraph {
  const apps = env.apps;
  const nodes = new Map<string, MapNode>();
  const roleIds: Record<string, string> = {};
  const targetIds: Record<string, string> = {};
  const blank = (id: string, kind: NodeKind, name: string): MapNode => ({
    id,
    kind,
    name,
    detail: null,
    app: null,
    role: null,
    resource: null,
    readable: true,
    calls: 0,
    failed: 0,
    p95: 0,
    last: "",
    state: "healthy",
    folded: 0,
    column: 0,
    x: 0,
    y: 0,
  });
  const node = (id: string, make: () => MapNode): MapNode => {
    let n = nodes.get(id);
    if (!n) {
      n = make();
      nodes.set(id, n);
    }
    return n;
  };
  const appNode = (app: AzAppSummary) =>
    node(`app:${lower(app.name)}`, () => ({ ...blank(`app:${lower(app.name)}`, "app", app.role || app.name), app }));
  const roleNode = (role: string): MapNode => {
    const app = appOfRole(role, apps);
    const n = app ? appNode(app) : node(`role:${lower(role)}`, () => blank(`role:${lower(role)}`, "role", role));
    n.role ??= role;
    roleIds[lower(role)] = n.id;
    return n;
  };
  for (const app of apps) appNode(app);

  const edges = new Map<string, MapEdge>();
  const edge = (from: MapNode, to: MapNode, row: Totals, flags: { async?: boolean; image?: boolean } = {}) => {
    const async = !!flags.async;
    // Messages both ways between the same two are one line.
    const [a, b] = async ? [from.id, to.id].sort() : [from.id, to.id];
    const id = `${async ? "~" : "→"}${a}|${b}`;
    let e = edges.get(id);
    if (!e) {
      e = {
        id,
        from: from.id,
        to: to.id,
        calls: 0,
        failed: 0,
        p95: 0,
        async,
        both: false,
        image: !!flags.image,
        state: "healthy",
      };
      edges.set(id, e);
    } else if (async && e.from !== from.id) e.both = true;
    const t: Totals = { calls: e.calls, failed: e.failed, p95: e.p95, last: "" };
    add(t, row);
    Object.assign(e, { calls: t.calls, failed: t.failed, p95: t.p95 });
  };

  const totals = (r: MapRow): Totals => ({ calls: r.calls, failed: r.failed, p95: r.p95, last: r.last });
  const messages: MapRow[] = [];
  for (const r of rows) {
    if (r.part === "role") {
      if (!r.callee) continue;
      add(roleNode(r.callee), totals(r));
    } else if (r.part === "entry") {
      if (!r.callee) continue;
      if (r.caller === "message") {
        messages.push(r);
        continue;
      }
      const outside = node("outside", () => blank("outside", "outside", "outside"));
      add(outside, totals(r));
      edge(outside, roleNode(r.callee), totals(r));
    } else {
      if (!r.caller) continue;
      if (!r.callee && isNoise(r.target, r.type)) continue;
      const from = roleNode(r.caller);
      const target = classifyTarget(r.target, r.type);
      const app = r.callee ? undefined : target.kind === "http" ? appOfHost(target.host, apps) : undefined;
      let to: MapNode;
      if (r.callee) to = roleNode(r.callee);
      else if (app) to = appNode(app);
      else {
        to = node(target.key, () => ({ ...blank(target.key, target.kind, target.name), detail: target.detail }));
        add(to, totals(r));
        if (target.detail && !(to.detail ?? "").split(", ").includes(target.detail))
          to.detail = to.detail ? `${to.detail}, ${target.detail}` : target.detail;
      }
      targetIds[lower(r.target)] = to.id;
      edge(from, to, totals(r), { async: to.kind === "serviceBus" });
    }
  }
  // A message is received from the namespace the role talks to the most, else the busiest one.
  const busiestBus = [...nodes.values()].filter((n) => n.kind === "serviceBus").sort((a, b) => b.calls - a.calls)[0];
  for (const r of messages) {
    const to = roleNode(r.callee);
    const bus = [...edges.values()]
      .filter((e) => e.async && (e.from === to.id || e.to === to.id))
      .sort((a, b) => b.calls - a.calls)[0];
    const busId = bus ? (bus.from === to.id ? bus.to : bus.from) : (busiestBus?.id ?? "serviceBus:");
    const from = node(busId, () => ({ ...blank(busId, "serviceBus", "Service Bus") }));
    edge(from, to, totals(r), { async: true });
  }
  // Images come from a registry.
  for (const app of apps) {
    const serving = app.revisions.find((r) => r.trafficWeight > 0) ?? app.revisions[0];
    const host = serving ? registryOfImage(serving.image) : null;
    if (!host) continue;
    const name = host.split(".")[0]!;
    const reg = node(`registry:${name}`, () => ({ ...blank(`registry:${name}`, "registry", name), detail: host }));
    edge(reg, appNode(app), { calls: 0, failed: 0, p95: 0, last: "" }, { image: true });
  }

  // Readable or known from traces only.
  const known = new Set(registries.map(lower));
  for (const n of nodes.values()) {
    const kind = RESOURCE_KIND[n.kind];
    if (!kind) continue;
    n.resource = env.resources.find((r) => r.kind === kind && lower(r.name) === lower(n.name)) ?? null;
    n.readable = n.resource !== null || (n.kind === "registry" && known.has(lower(n.name)));
  }

  // States: an app by its revisions and its last hour, the rest by their calls.
  const byRole = env.health?.byRole ?? [];
  for (const n of nodes.values()) {
    if (n.app) {
      const hour = byRole.find((h) => n.role && lower(h.role) === lower(n.role));
      const states: AzState[] = [appState(n.app)];
      if (hour && hour.requests > 0) states.push(shareState(hour.requests, hour.failed, hour.p95Ms ?? 0));
      else if (n.calls > 0) states.push(shareState(n.calls, n.failed, n.p95));
      n.state = worst(states);
    } else n.state = n.kind === "outside" && n.calls === 0 ? "notYet" : shareState(n.calls, n.failed, n.p95);
  }
  for (const e of edges.values()) e.state = e.image ? "healthy" : shareState(e.calls, e.failed, e.p95);

  const folded = fold(nodes, edges, maxNodes, roleIds, targetIds);
  const { width, height } = layout([...nodes.values()], [...edges.values()]);
  const requests = [...nodes.values()]
    .filter((n) => n.kind === "app" || n.kind === "role")
    .reduce((s, n) => s + n.calls, 0);
  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    width,
    height,
    folded,
    requests,
    roleIds,
    targetIds,
  };
}

/** Keeps the apps and the busiest services; the rest becomes one "N more" box. */
function fold(
  nodes: Map<string, MapNode>,
  edges: Map<string, MapEdge>,
  max: number,
  roleIds: Record<string, string>,
  targetIds: Record<string, string>,
): number {
  if (nodes.size <= max) return 0;
  const order = [...nodes.values()].sort(
    (a, b) =>
      RANK_KIND[a.kind] - RANK_KIND[b.kind] ||
      Number(b.state === "failing") - Number(a.state === "failing") ||
      b.calls - a.calls ||
      a.name.localeCompare(b.name),
  );
  const keep = new Set<string>();
  let apps = 0;
  for (const n of order) {
    if (keep.size >= max - 1) break;
    if (n.kind === "app" || n.kind === "role") {
      if (apps >= MAX_APPS) continue;
      apps++;
    }
    keep.add(n.id);
  }
  const gone = order.filter((n) => !keep.has(n.id));
  if (!gone.length) return 0;
  const more: MapNode = {
    ...gone[0]!,
    id: "more",
    kind: "more",
    name: "",
    detail: null,
    app: null,
    role: null,
    resource: null,
    readable: true,
    calls: 0,
    failed: 0,
    p95: 0,
    last: "",
    folded: gone.length,
  };
  for (const n of gone) {
    add(more, n);
    nodes.delete(n.id);
  }
  more.state = worst(gone.map((n) => n.state));
  nodes.set("more", more);
  const goneIds = new Set(gone.map((n) => n.id));
  for (const map of [roleIds, targetIds]) for (const k of Object.keys(map)) if (goneIds.has(map[k]!)) map[k] = "more";
  const merged = new Map<string, MapEdge>();
  for (const e of edges.values()) {
    const from = goneIds.has(e.from) ? "more" : e.from;
    const to = goneIds.has(e.to) ? "more" : e.to;
    if (from === to) continue;
    const id = `${e.async ? "~" : "→"}${from}|${to}`;
    const was = merged.get(id);
    if (was) {
      was.calls += e.calls;
      was.failed += e.failed;
      was.p95 = Math.max(was.p95, e.p95);
      was.both ||= e.both;
      was.state = worst([was.state, e.state]);
    } else merged.set(id, { ...e, id, from, to });
  }
  edges.clear();
  for (const [id, e] of merged) edges.set(id, e);
  return gone.length;
}

/** Columns in the order requests flow: who calls and the registries, the apps by depth, then the services. */
function layout(nodes: MapNode[], edges: MapEdge[]): { width: number; height: number } {
  const isApp = (n: MapNode) => n.kind === "app" || n.kind === "role";
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const starts = nodes.filter(
    (n) => isApp(n) && edges.some((e) => e.to === n.id && !e.image && !isApp(byId.get(e.from)!)),
  );
  const queue = (starts.length ? starts : nodes.filter(isApp)).map((n) => n.id);
  for (const id of queue) depth.set(id, 1);
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) {
      if (e.from !== id || e.async || e.image) continue;
      const to = byId.get(e.to);
      if (!to || !isApp(to) || depth.has(to.id)) continue;
      depth.set(to.id, depth.get(id)! + 1);
      queue.push(to.id);
    }
  }
  const deepest = Math.max(1, ...depth.values());
  for (const n of nodes) {
    if (n.kind === "outside" || n.kind === "registry") n.column = 0;
    else if (isApp(n)) n.column = depth.get(n.id) ?? 1;
    else n.column = deepest + 1;
  }
  const columns = new Map<number, MapNode[]>();
  for (const n of nodes) columns.set(n.column, [...(columns.get(n.column) ?? []), n]);
  const rows = Math.max(1, ...[...columns.values()].map((c) => c.length));
  const last = Math.max(0, ...columns.keys());
  for (const [column, list] of columns) {
    list.sort(
      (a, b) =>
        Number(b.kind === "outside") - Number(a.kind === "outside") ||
        Number(a.kind === "more") - Number(b.kind === "more") ||
        b.calls - a.calls ||
        a.name.localeCompare(b.name),
    );
    const offset = ((rows - list.length) * ROW_H) / 2;
    list.forEach((n, i) => {
      n.x = PAD + column * COL_W;
      n.y = PAD + offset + i * ROW_H;
    });
  }
  return { width: PAD * 2 + last * COL_W + NODE_W, height: PAD * 2 + (rows - 1) * ROW_H + NODE_H };
}

/** The line of an edge: right side to left side, a curve under the boxes when it goes back. */
export function edgePath(from: Pick<MapNode, "x" | "y">, to: Pick<MapNode, "x" | "y">): string {
  const y1 = from.y + NODE_H / 2;
  const y2 = to.y + NODE_H / 2;
  if (to.x > from.x) {
    const x1 = from.x + NODE_W;
    const x2 = to.x;
    const mid = (x1 + x2) / 2;
    return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
  }
  if (to.x < from.x) {
    const x1 = from.x;
    const x2 = to.x + NODE_W;
    const mid = (x1 + x2) / 2;
    return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
  }
  // The same column: out to the right and back.
  const x = from.x + NODE_W;
  return `M${x} ${y1} C${x + 40} ${y1} ${x + 40} ${y2} ${x} ${y2}`;
}

/** Where an edge's numbers go: its middle. */
export function edgeMiddle(from: Pick<MapNode, "x" | "y">, to: Pick<MapNode, "x" | "y">): { x: number; y: number } {
  return { x: (from.x + to.x + NODE_W) / 2, y: (from.y + to.y + NODE_H) / 2 };
}

/** The nodes a set of roles (a ticket's apps) touch: them and what they call or are called by. */
export function touchedIds(graph: MapGraph, roles: readonly string[]): Set<string> {
  const own = new Set(roles.map((r) => graph.roleIds[lower(r)]).filter((id): id is string => !!id));
  for (const n of graph.nodes) if (n.app && roles.some((r) => lower(r) === lower(n.app!.name))) own.add(n.id);
  return own;
}
