import { describe, expect, it } from "vitest";
import type { AzEnvOverview, AzResource } from "@/platform/ipc";
import { alertRoute, findResource, kindLabel, resourceName, routeOfResource } from "./resourceRoutes";

const resource = (env: string, name: string, kind: AzResource["kind"]): AzResource => ({
  id: `/subscriptions/0000/resourceGroups/rg-${env}/providers/X/${name}`,
  name,
  kind,
  type: "X",
  location: "eastus",
  resourceGroup: `rg-${env}`,
});

const env = (name: string, resources: AzResource[], apps: string[] = []): AzEnvOverview => ({
  name,
  label: "",
  prod: name === "prod",
  resourceGroups: [`rg-${name}`],
  resources,
  apps: apps.map((app) => ({
    id: `/subscriptions/0000/resourceGroups/rg-${name}/providers/Microsoft.App/containerApps/${app}`,
    name: app,
    role: app.split("-").at(-1)!,
    latestRevision: `${app}--r1`,
    runningStatus: "Running",
    fqdn: null,
    revisions: [],
  })),
  health: null,
  errors: [],
});

const envs = [
  env(
    "dev",
    [resource("dev", "appcs-dev", "appConfiguration"), resource("dev", "pg-shared", "postgres")],
    ["ca-dev-api"],
  ),
  env(
    "prod",
    [resource("prod", "pg-shared", "postgres"), resource("prod", "law-prod", "logAnalytics")],
    ["ca-prod-api"],
  ),
];

describe("routeOfResource", () => {
  it("opens the page of the resource's kind", () => {
    expect(routeOfResource("dev", { kind: "containerApp", name: "ca-dev-api" })).toEqual({
      page: "app",
      env: "dev",
      name: "ca-dev-api",
    });
    expect(routeOfResource("dev", { kind: "postgres", name: "pg" })).toEqual({
      page: "postgres",
      env: "dev",
      name: "pg",
    });
    expect(routeOfResource("dev", { kind: "serviceBus", name: "sb" })).toEqual({ page: "bus", env: "dev", name: "sb" });
    expect(routeOfResource("dev", { kind: "registry", name: "acr" })).toEqual({
      page: "registry",
      env: "dev",
      name: "acr",
    });
    expect(routeOfResource("dev", { kind: "redis", name: "redis-x" })).toEqual({
      page: "redis",
      env: "dev",
      name: "redis-x",
    });
    expect(routeOfResource("dev", { kind: "storage", name: "stx" })).toEqual({
      page: "storage",
      env: "dev",
      name: "stx",
    });
  });

  it("opens the environment's configuration for a store or a vault, whose route name is a key", () => {
    expect(routeOfResource("dev", { kind: "appConfiguration", name: "appcs" })).toEqual({ page: "config", env: "dev" });
    expect(routeOfResource("dev", { kind: "keyVault", name: "kv" })).toEqual({ page: "config", env: "dev" });
  });

  it("has no page for the rest", () => {
    expect(routeOfResource("dev", { kind: "logAnalytics", name: "law" })).toBeNull();
    expect(routeOfResource("dev", { kind: "other", name: "x" })).toBeNull();
  });
});

describe("findResource", () => {
  it("finds by full id first, case aside", () => {
    const found = findResource(envs, envs[1]!.resources[0]!.id.toUpperCase());
    expect(found?.env).toBe("prod");
    expect(found?.resource.name).toBe("pg-shared");
  });

  it("finds by name, in the environment it is told first", () => {
    expect(findResource(envs, "pg-shared")?.env).toBe("dev");
    expect(findResource(envs, "pg-shared", "prod")?.env).toBe("prod");
  });

  it("counts apps as container apps", () => {
    expect(findResource(envs, "ca-prod-api")).toEqual({
      env: "prod",
      resource: { id: envs[1]!.apps[0]!.id, name: "ca-prod-api", kind: "containerApp" },
    });
  });

  it("finds nothing for an unknown or empty target", () => {
    expect(findResource(envs, "nope")).toBeNull();
    expect(findResource(envs, "  ")).toBeNull();
  });
});

describe("alertRoute", () => {
  it("leads to the page of what the alert fired on", () => {
    expect(alertRoute({ target: envs[0]!.apps[0]!.id, environment: "dev" }, envs)).toEqual({
      page: "app",
      env: "dev",
      name: "ca-dev-api",
    });
    expect(alertRoute({ target: "law-prod", environment: "prod" }, envs)).toBeNull();
  });
});

it("names kinds and the last part of an id", () => {
  expect(kindLabel("keyVault")).toBe("Key Vault");
  expect(resourceName("/subscriptions/0/resourceGroups/rg/providers/Microsoft.App/containerApps/ca-api")).toBe(
    "ca-api",
  );
  expect(resourceName("ca-api")).toBe("ca-api");
});
