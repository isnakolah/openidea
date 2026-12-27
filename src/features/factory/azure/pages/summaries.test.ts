import { describe, expect, it } from "vitest";
import type { AzAppSummary, AzEnvOverview, AzHealth, AzRevision } from "@/platform/ipc";
import {
  envHeadline,
  envSubline,
  lastDeploy,
  problemsOf,
  replicasOf,
  servingRevision,
  shortRevision,
  trafficSplit,
} from "./summaries";

const revision = (name: string, extra: Partial<AzRevision> = {}): AzRevision => ({
  name,
  active: true,
  trafficWeight: 100,
  image: "acr.azurecr.io/api:1",
  createdTime: "2026-12-26T10:41:00Z",
  healthState: "Healthy",
  provisioningState: "Provisioned",
  runningState: "Running",
  replicas: 2,
  ...extra,
});

const app = (name: string, revisions: AzRevision[]): AzAppSummary => ({
  id: `/apps/${name}`,
  name,
  role: name,
  latestRevision: revisions[0]?.name ?? "",
  runningStatus: "Running",
  fqdn: null,
  revisions,
});

const health = (requests: number, failed: number, p95Ms = 200): AzHealth => ({
  windowMinutes: 60,
  requests,
  failed,
  p95Ms,
  perMinute: [],
  byRole: [],
});

const env = (extra: Partial<AzEnvOverview> = {}): AzEnvOverview => ({
  name: "nonprod",
  label: "",
  prod: false,
  resourceGroups: ["rg-np"],
  resources: [],
  apps: [app("api", [revision("api--r1")])],
  health: health(24_000, 10),
  errors: [],
  ...extra,
});

describe("revisions", () => {
  it("names the revision that takes the most traffic", () => {
    const split = app("api", [
      revision("api--old", { trafficWeight: 20, replicas: 1 }),
      revision("api--new", { trafficWeight: 80, replicas: 3 }),
      revision("api--gone", { active: false, trafficWeight: 0, replicas: 0 }),
    ]);
    expect(servingRevision(split)).toBe("api--new");
    expect(replicasOf(split)).toBe(4);
    expect(trafficSplit(split)).toBe("new 80% · old 20%");
    expect(trafficSplit(app("api", [revision("api--r1")]))).toBeNull();
  });

  it("counts the replicas of all active revisions when none takes traffic", () => {
    expect(replicasOf(app("worker", [revision("w--1", { trafficWeight: 0, replicas: 2 })]))).toBe(2);
  });

  it("shortens a revision name to its own part", () => {
    expect(shortRevision("ca-orders-np-api--r0f3a2")).toBe("r0f3a2");
    expect(shortRevision("plain")).toBe("plain");
    expect(shortRevision("trailing--")).toBe("trailing--");
  });

  it("finds the newest active revision of the environment", () => {
    const e = env({
      apps: [
        app("api", [revision("a", { createdTime: "2026-12-26T10:41:00Z" })]),
        app("bff", [
          revision("b", { createdTime: "2026-12-26T08:20:00Z" }),
          revision("c", { active: false, createdTime: "2026-12-26T11:00:00Z" }),
        ]),
      ],
    });
    expect(lastDeploy(e)).toBe(Date.parse("2026-12-26T10:41:00Z"));
    expect(lastDeploy(env({ apps: [] }))).toBeNull();
  });
});

describe("envHeadline", () => {
  it("names the failing app first", () => {
    const failing = env({ apps: [app("api", [revision("api--r2", { healthState: "Unhealthy" })])] });
    expect(envHeadline(failing)).toBe("Nonprod: api is failing");
  });

  it("says when requests fail without a failing app", () => {
    expect(envHeadline(env({ health: health(1000, 31) }))).toBe("Nonprod: 3.1% of requests fail");
  });

  it("says healthy, with its label", () => {
    expect(envHeadline(env({ label: "Staging" }))).toBe("Staging is healthy");
    expect(envHeadline(env({ health: health(1000, 0, 1900) }))).toBe("Nonprod: something to watch");
  });

  it("says what runs under the headline", () => {
    expect(envSubline(env())).toBe("1 of 1 healthy · 400/min · 0.04% 5xx · p95 200 ms · 1 resource group");
  });
});

describe("problemsOf", () => {
  it("lists failing apps, failing requests, slow requests and partial reads, the worst first", () => {
    const envs = [
      env({
        name: "nonprod",
        apps: [app("api", [revision("api--r2", { provisioningState: "Failed" })])],
        health: health(1000, 31, 1900),
        errors: ["Key Vault: 403", "Service Bus: 403"],
      }),
      env({ name: "prod", health: health(1000, 0) }),
    ];
    const problems = problemsOf(envs);
    expect(problems.map((p) => [p.env, p.state])).toEqual([
      ["nonprod", "failing"],
      ["nonprod", "failing"],
      ["nonprod", "watch"],
      ["nonprod", "watch"],
    ]);
    expect(problems[0]).toMatchObject({ app: "api", text: "api fails in Nonprod (api--r2)" });
    expect(problems[1]!.text).toBe("3.1% of requests in Nonprod answer 5xx in the last 60 min");
    expect(problems[2]!.text).toBe("Requests in Nonprod are slow: p95 1.9 s");
    expect(problems[3]!.text).toBe("Nonprod could not be read in full: Key Vault: 403 (and 1 more)");
  });

  it("finds nothing wrong in a healthy environment", () => {
    expect(problemsOf([env()])).toEqual([]);
  });
});
