import { describe, expect, it } from "vitest";
import type { AzAppSummary, AzEnvOverview, AzResource, AzRevision } from "@/platform/ipc";
import { buildGraph, classifyTarget, isNoise, MAX_NODES, shareState, touchedIds } from "./graph";
import type { MapRow } from "./kql";

const revision = (name: string, image = "crorders.azurecr.io/api@sha256:1"): AzRevision => ({
  name,
  active: true,
  trafficWeight: 100,
  image,
  createdTime: "2026-12-26T10:41:00Z",
  healthState: "Healthy",
  provisioningState: "Provisioned",
  runningState: "Running",
  replicas: 1,
});

const app = (name: string, role: string, image?: string): AzAppSummary => ({
  id: `/apps/${name}`,
  name,
  role,
  latestRevision: `${name}--0000001`,
  runningStatus: "Running",
  fqdn: `${name}.internal.example.azurecontainerapps.io`,
  revisions: [revision(`${name}--0000001`, image)],
});

const resource = (name: string, kind: AzResource["kind"]): AzResource => ({
  id: `/res/${name}`,
  name,
  kind,
  type: "",
  location: "eastus",
  resourceGroup: "rg",
});

const API = "ca-orders-np-eus-api";
const BFF = "ca-orders-np-eus-bff";
const WORKER = "ca-orders-np-eus-worker";

const env = (resources: AzResource[] = []): Pick<AzEnvOverview, "apps" | "resources" | "health"> => ({
  apps: [app(BFF, "bff"), app(API, "api"), app(WORKER, "worker")],
  resources,
  health: null,
});

const row = (r: Partial<MapRow> & Pick<MapRow, "part">): MapRow => ({
  caller: "",
  callee: "",
  target: "",
  type: "",
  calls: 0,
  failed: 0,
  p95: 0,
  last: "2026-12-26T22:00:00Z",
  ...r,
});

const ROWS: MapRow[] = [
  row({ part: "role", callee: BFF, calls: 900 }),
  row({ part: "role", callee: API, calls: 600 }),
  row({ part: "role", callee: WORKER, calls: 40 }),
  row({ part: "entry", caller: "outside", callee: BFF, calls: 900 }),
  row({ part: "dep", caller: BFF, callee: API, target: `${API}.internal`, type: "HTTP", calls: 600, failed: 12 }),
  row({
    part: "dep",
    caller: API,
    target: "psql-orders-np.postgres.database.azure.com | ordersdb",
    type: "postgresql",
    calls: 1500,
  }),
  row({
    part: "dep",
    caller: API,
    target: "sbns-shared-np.servicebus.windows.net/sbt-certificates",
    type: "Azure Service Bus",
    calls: 40,
  }),
  row({ part: "entry", caller: "message", callee: WORKER, calls: 40 }),
];

describe("classifyTarget", () => {
  it("names the service a dependency target is", () => {
    expect(classifyTarget("sbns-x.servicebus.windows.net/sbt-a/Subscriptions/s", "")).toMatchObject({
      kind: "serviceBus",
      key: "serviceBus:sbns-x",
      detail: "sbt-a",
    });
    expect(classifyTarget("psql-x.postgres.database.azure.com | ordersdb", "postgresql")).toMatchObject({
      kind: "postgres",
      name: "psql-x",
      detail: "ordersdb",
    });
    expect(classifyTarget("appcs-x.azconfig.io", "HTTP").kind).toBe("appConfiguration");
    expect(classifyTarget("kv-x.vault.azure.net", "HTTP").kind).toBe("keyVault");
    expect(classifyTarget("st1.blob.core.windows.net/c", "Azure blob")).toMatchObject({
      kind: "storage",
      detail: "blob",
    });
    expect(classifyTarget("https://login.example.com:443/path", "HTTP")).toMatchObject({
      kind: "http",
      key: "http:login.example.com",
    });
  });
});

describe("shareState", () => {
  it("reads nothing called as healthy and 1 % failing as failing", () => {
    expect(shareState(0, 0)).toBe("healthy");
    expect(shareState(100, 1)).toBe("failing");
    expect(shareState(1000, 3)).toBe("watch");
    expect(shareState(1000, 0, 1500)).toBe("watch");
    expect(shareState(1000, 0, 100)).toBe("healthy");
  });
});

describe("buildGraph", () => {
  it("draws apps, the services they call, and who calls them from dependency rows", () => {
    const g = buildGraph({ rows: ROWS, env: env([resource("psql-orders-np", "postgres")]) });
    const ids = g.nodes.map((n) => n.id).sort();
    expect(ids).toEqual(
      [
        "app:ca-orders-np-eus-api",
        "app:ca-orders-np-eus-bff",
        "app:ca-orders-np-eus-worker",
        "outside",
        "postgres:psql-orders-np",
        "registry:crorders",
        "serviceBus:sbns-shared-np",
      ].sort(),
    );
    expect(g.requests).toBe(1540);
    const call = g.edges.find((e) => e.from === `app:${BFF}` && e.to === `app:${API}`);
    expect(call).toMatchObject({ calls: 600, failed: 12, async: false, state: "failing" });
    expect(g.roleIds[API.toLowerCase()]).toBe(`app:${API}`);
  });

  it("draws Service Bus and the registry this sign-in cannot read as external nodes", () => {
    const g = buildGraph({ rows: ROWS, env: env() });
    const bus = g.nodes.find((n) => n.kind === "serviceBus")!;
    expect(bus).toMatchObject({ readable: false, resource: null, detail: "sbt-certificates" });
    const registry = g.nodes.find((n) => n.kind === "registry")!;
    expect(registry.readable).toBe(false);
    expect(
      buildGraph({ rows: ROWS, env: env(), registries: ["crorders"] }).nodes.find((n) => n.kind === "registry")!
        .readable,
    ).toBe(true);
    // The worker receives from the namespace the API sends to: one async line each way.
    const toWorker = g.edges.find((e) => e.async && (e.to === `app:${WORKER}` || e.from === `app:${WORKER}`));
    expect(toWorker).toMatchObject({ async: true });
    expect([toWorker!.from, toWorker!.to]).toContain(bus.id);
    expect(g.edges.filter((e) => e.image).every((e) => e.from === registry.id)).toBe(true);
  });

  it("lays out who calls, then the apps by depth, then the services", () => {
    const g = buildGraph({ rows: ROWS, env: env() });
    const col = (id: string) => g.nodes.find((n) => n.id === id)!.column;
    expect(col("outside")).toBe(0);
    expect(col(`app:${BFF}`)).toBe(1);
    expect(col(`app:${API}`)).toBe(2);
    expect(col("postgres:psql-orders-np")).toBeGreaterThan(col(`app:${API}`));
    expect(g.width).toBeGreaterThan(0);
    expect(g.height).toBeGreaterThan(0);
  });

  it("still draws every app on a quiet night with no rows", () => {
    const g = buildGraph({ rows: [], env: env() });
    expect(g.nodes.filter((n) => n.kind === "app")).toHaveLength(3);
    expect(g.requests).toBe(0);
    expect(g.edges.every((e) => e.image)).toBe(true);
  });

  it("folds the least called services into one N more box", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      row({ part: "dep", caller: API, target: `host${i}.example.com`, type: "HTTP", calls: 100 - i }),
    );
    const g = buildGraph({ rows: [...ROWS, ...many], env: env() });
    expect(g.nodes.length).toBeLessThanOrEqual(MAX_NODES);
    const more = g.nodes.find((n) => n.kind === "more")!;
    expect(more.folded).toBe(g.folded);
    expect(g.folded).toBeGreaterThan(0);
    // The apps and the busiest host stay; edges into folded hosts become one edge into "more".
    expect(g.nodes.filter((n) => n.kind === "app")).toHaveLength(3);
    expect(g.nodes.some((n) => n.id === "http:host0.example.com")).toBe(true);
    expect(g.edges.filter((e) => e.to === "more" && !e.async)).toHaveLength(1);
    expect(g.targetIds["host29.example.com"]).toBe("more");
  });

  it("finds the nodes a ticket's roles touch", () => {
    const g = buildGraph({ rows: ROWS, env: env() });
    expect([...touchedIds(g, [API])]).toEqual([`app:${API}`]);
  });
});

describe("isNoise", () => {
  it("leaves out calls that are not another service", () => {
    expect(isNoise("SecretClient.GetPropertiesOfSecrets", "InProc | Microsoft.KeyVault")).toBe(true);
    expect(isNoise("localhost:12356", "HTTP")).toBe(true);
    expect(isNoise("eastus-8.in.applicationinsights.azure.com", "HTTP")).toBe(true);
    expect(isNoise("10.112.54.13:8502", "redis")).toBe(true);
    expect(isNoise("kvordersdeveus001.vault.azure.net", "HTTP")).toBe(false);
    expect(isNoise("psql-x.postgres.database.azure.com | ordersdb", "postgresql")).toBe(false);
  });
});
