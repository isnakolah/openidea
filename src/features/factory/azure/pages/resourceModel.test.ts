import { describe, expect, it } from "vitest";
import type { AzConfigCell, AzEnvOverview, AzRegistry, AzRevision } from "@/platform/ipc";
import {
  appOfRole,
  armParts,
  daysLeft,
  deadLetterState,
  emptyColumns,
  flagName,
  imageRuns,
  keyDiff,
  lastValue,
  levelState,
  looksSecret,
  parseImage,
  registryNames,
  sameRole,
  secretState,
  seriesValues,
  serverState,
  shortDigest,
  shownValue,
  sourceFor,
  sumValues,
  tagKey,
  vaultSecretName,
} from "./resourceModel";

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-12-26T10:00:00Z");

const cell = (over: Partial<AzConfigCell> = {}): AzConfigCell => ({
  env: "dev",
  present: true,
  value: "x",
  masked: false,
  keyVaultRef: null,
  contentType: null,
  lastModified: null,
  locked: false,
  ...over,
});

const revision = (over: Partial<AzRevision> = {}): AzRevision => ({
  name: "r-1",
  active: true,
  trafficWeight: 100,
  image: "acrshop.azurecr.io/shop-api:1.0",
  createdTime: "2026-12-26T09:00:00Z",
  healthState: "Healthy",
  provisioningState: "Provisioned",
  runningState: "Running",
  replicas: 1,
  ...over,
});

const env = (name: string, revisions: AzRevision[], resources: AzEnvOverview["resources"] = []): AzEnvOverview => ({
  name,
  label: name,
  prod: name === "prod",
  resourceGroups: [],
  resources,
  apps: [
    {
      id: `/subscriptions/s/resourceGroups/rg-${name}/providers/Microsoft.App/containerApps/ca-shop-api-${name}`,
      name: `ca-shop-api-${name}`,
      role: "api",
      latestRevision: revisions[0]?.name ?? "",
      runningStatus: "Running",
      fqdn: null,
      revisions,
    },
  ],
  health: null,
  errors: [],
});

describe("resources", () => {
  it("reads the subscription, group and name of an ARM id", () => {
    expect(
      armParts("/subscriptions/abc/resourceGroups/rg-shop-dev/providers/Microsoft.App/containerApps/ca-api"),
    ).toEqual({
      subscription: "abc",
      resourceGroup: "rg-shop-dev",
      name: "ca-api",
    });
    expect(armParts("/subscriptions/abc")).toEqual({ subscription: "abc", resourceGroup: null, name: "abc" });
  });

  it("knows an app by its cloud role name", () => {
    const app = { name: "ca-shop-api-dev", role: "api" };
    expect(sameRole("ca-shop-api-dev", app)).toBe(true);
    expect(sameRole("API", app)).toBe(true);
    expect(sameRole("shop-api", app)).toBe(true);
    expect(sameRole("ca-shop-bff-dev", app)).toBe(false);
    expect(sameRole("", app)).toBe(false);
    const apps = [
      { name: "ca-shop-bff", role: "bff" },
      { name: "ca-shop-api", role: "api" },
    ];
    expect(appOfRole(apps, "ca-shop-api")?.role).toBe("api");
    expect(appOfRole(apps, "worker")).toBeUndefined();
  });

  it("lists registries once, those of the environments first", () => {
    const registry = { id: "r", name: "acrShop", kind: "registry" as const, type: "", location: "", resourceGroup: "" };
    expect(registryNames([env("dev", [], [registry])], ["acrshop", "acrprod"])).toEqual(["acrShop", "acrprod"]);
  });
});

describe("metrics", () => {
  const series = {
    name: "Requests",
    unit: "Count",
    points: [
      { t: "a", total: 3, average: 1, maximum: 2 },
      { t: "b", total: null, average: null, maximum: null },
      { t: "c", total: 5, average: 2, maximum: 4 },
    ],
  };

  it("reads the aggregation asked for, and nothing where Azure had nothing", () => {
    expect(seriesValues(series, "total")).toEqual([3, null, 5]);
    expect(seriesValues(series, "maximum")).toEqual([2, null, 4]);
    expect(seriesValues(undefined, "total")).toEqual([]);
    expect(lastValue([1, 2, null])).toBe(2);
    expect(lastValue([null])).toBeNull();
    expect(sumValues([1, null, 2])).toBe(3);
  });

  it("puts a level in a state", () => {
    expect(levelState(95, 75, 90)).toBe("failing");
    expect(levelState(80, 75, 90)).toBe("watch");
    expect(levelState(10, 75, 90)).toBe("healthy");
    expect(levelState(null, 75, 90)).toBeUndefined();
  });
});

describe("App Configuration", () => {
  it("finds keys that are missing somewhere or differ", () => {
    expect(keyDiff([cell(), cell({ env: "prod" })])).toBe("same");
    expect(keyDiff([cell(), cell({ env: "prod", value: "y" })])).toBe("differs");
    expect(keyDiff([cell(), cell({ env: "prod", present: false, value: null })])).toBe("missing");
    const gone = cell({ env: "prod", present: false, value: null });
    expect(emptyColumns([{ cells: [cell(), gone] }, { cells: [cell({ value: "y" }), gone] }])).toEqual(
      new Set(["prod"]),
    );
    expect(keyDiff([cell(), gone], new Set(["prod"]))).toBe("same");
  });

  it("counts masked values as equal and compares Key Vault references by secret", () => {
    expect(keyDiff([cell({ masked: true, value: null }), cell({ masked: true, value: null })])).toBe("same");
    const ref = (vault: string) =>
      cell({ value: null, keyVaultRef: `https://${vault}.vault.azure.net/secrets/db-password` });
    expect(keyDiff([ref("kv-dev"), ref("kv-prod")])).toBe("same");
  });

  it("never shows a masked value, and a reference by its secret", () => {
    expect(shownValue(cell({ masked: true, value: null }))).toEqual({ kind: "masked" });
    expect(shownValue(cell({ present: false, value: null }))).toEqual({ kind: "missing" });
    expect(shownValue(cell({ value: null, keyVaultRef: "https://kv.vault.azure.net/secrets/api-key/abc" }))).toEqual({
      kind: "vault",
      secret: "api-key",
      uri: "https://kv.vault.azure.net/secrets/api-key/abc",
    });
    expect(shownValue({ masked: false, value: "on", keyVaultRef: null })).toEqual({ kind: "value", text: "on" });
    expect(vaultSecretName("not a uri")).toBe("not a uri");
  });

  it("reads a feature flag as its name and on or off", () => {
    const type = "application/vnd.microsoft.appconfig.ff+json;charset=utf-8";
    const json = '{"id":"IsApiOn","enabled":true,"conditions":{}}';
    expect(flagName(".appconfig.featureflag/IsApiOn")).toBe("IsApiOn");
    expect(flagName("Api:Url")).toBeNull();
    expect(shownValue(cell({ value: json, contentType: type }))).toEqual({ kind: "flag", on: true, text: json });
    expect(shownValue(cell({ value: '{"enabled":false}', contentType: type }))).toMatchObject({ on: false });
    expect(shownValue(cell({ value: "not json", contentType: type }))).toEqual({ kind: "value", text: "not json" });
    expect(shownValue(cell({ value: json }))).toEqual({ kind: "value", text: json });
  });

  it("knows a secret-looking key as the host does", () => {
    expect(looksSecret("Db:ConnectionString")).toBe(true);
    expect(looksSecret("Stripe:ApiKey")).toBe(true);
    expect(looksSecret("Plain", "application/x-password")).toBe(true);
    expect(looksSecret("Certificates:Issuer")).toBe(false);
  });
});

describe("Key Vault", () => {
  it("watches secrets that expire within 30 days", () => {
    const at = (days: number) => new Date(NOW + days * DAY).toISOString();
    expect(secretState({ enabled: true, expires: null }, NOW)).toBe("healthy");
    expect(secretState({ enabled: true, expires: at(45) }, NOW)).toBe("healthy");
    expect(secretState({ enabled: true, expires: at(12) }, NOW)).toBe("watch");
    expect(secretState({ enabled: true, expires: at(-1) }, NOW)).toBe("failing");
    expect(secretState({ enabled: false, expires: at(-1) }, NOW)).toBe("notYet");
    expect(daysLeft(at(12.5), NOW)).toBe(12);
    expect(daysLeft(null, NOW)).toBeNull();
  });
});

describe("Service Bus and PostgreSQL", () => {
  it("watches dead letters and fails on many", () => {
    expect(deadLetterState(0, "Active")).toBe("healthy");
    expect(deadLetterState(2, "Active")).toBe("watch");
    expect(deadLetterState(50, "Active")).toBe("failing");
    expect(deadLetterState(0, "ReceiveDisabled")).toBe("watch");
    expect(deadLetterState(0, "Disabled")).toBe("notYet");
  });

  it("reads a server's state", () => {
    expect(serverState("Ready")).toBe("healthy");
    expect(serverState("Stopped")).toBe("notYet");
    expect(serverState("Updating")).toBe("deploying");
    expect(serverState("Dropping")).toBe("watch");
  });

  it("finds the Database tool window's source of a server", () => {
    const sources = [
      { id: "a", host: "pg-shop-dev.postgres.database.azure.com", database: "postgres" },
      { id: "b", host: "PG-SHOP-DEV.postgres.database.azure.com", database: "shop" },
      { id: "c", host: "localhost", database: "shop" },
    ];
    expect(sourceFor(sources, "pg-shop-dev.postgres.database.azure.com", "shop")?.id).toBe("b");
    expect(sourceFor(sources, "pg-shop-dev.postgres.database.azure.com")?.id).toBe("a");
    expect(sourceFor(sources, "pg-other.postgres.database.azure.com")).toBeUndefined();
  });
});

describe("images", () => {
  it("reads image references", () => {
    expect(parseImage("acrshop.azurecr.io/shop/api:1.2@sha256:abc")).toEqual({
      registry: "acrshop.azurecr.io",
      repository: "shop/api",
      tag: "1.2",
      digest: "sha256:abc",
    });
    expect(parseImage("localhost:5000/api")).toEqual({
      registry: "localhost:5000",
      repository: "api",
      tag: null,
      digest: null,
    });
    expect(parseImage("nginx:1.27")).toEqual({ registry: "", repository: "nginx", tag: "1.27", digest: null });
    expect(parseImage("")).toBeNull();
    expect(shortDigest("sha256:9f2c0000000000e01")).toBe("sha256:9f2c…e01");
  });

  it("finds where each tag runs, by tag in this registry and by digest from anywhere", () => {
    const registry: AzRegistry = {
      name: "acrshop",
      loginServer: "acrshop.azurecr.io",
      sku: "Standard",
      repositories: [
        {
          name: "shop-api",
          tags: [
            { name: "1.1", digest: "sha256:new", createdTime: "", updatedTime: "" },
            { name: "1.0", digest: "sha256:old", createdTime: "", updatedTime: "" },
          ],
        },
      ],
    };
    const runs = imageRuns(registry, [
      env("dev", [revision({ name: "r-dev", image: "acrshop.azurecr.io/shop-api:1.1" })]),
      env("prod", [
        revision({ name: "r-prod", image: "acrprod.azurecr.io/shop-api@sha256:old", trafficWeight: 80 }),
        revision({ name: "r-gone", image: "acrshop.azurecr.io/shop-api:1.1", active: false }),
        revision({ name: "r-odd", image: "acrshop.azurecr.io/shop-api:0.9", trafficWeight: 20 }),
      ]),
    ]);
    expect(runs.byTag.get(tagKey("shop-api", "1.1"))?.map((r) => r.revision)).toEqual(["r-dev"]);
    expect(runs.byTag.get(tagKey("shop-api", "1.0"))).toEqual([
      { env: "prod", app: "ca-shop-api-prod", revision: "r-prod", traffic: 80, state: "healthy" },
    ]);
    expect(runs.unlisted.map((r) => r.revision)).toEqual(["r-odd"]);
  });
});
