import { beforeEach, describe, expect, it } from "vitest";
import type {
  AdoApproval,
  AzAlerts,
  AzAppSummary,
  AzEnvOverview,
  AzRevision,
  AzStatus,
  AzureConfig,
} from "@/platform/ipc";
import { appState, countsLine, envState, healthState, revisionState, runState, worst } from "./parts/Mark";
import {
  azureNews,
  back,
  currentEnv,
  firing,
  go,
  phaseOf,
  tabOfRoute,
  useAzure,
  waitingApprovals,
  type AzureRoute,
} from "./store";

const revision = (over: Partial<AzRevision> = {}): AzRevision => ({
  name: "r-1",
  active: true,
  trafficWeight: 100,
  image: "acr.azurecr.io/api:1",
  createdTime: "2026-12-26T10:00:00Z",
  healthState: "Healthy",
  provisioningState: "Provisioned",
  runningState: "Running",
  replicas: 1,
  ...over,
});

const app = (revisions: AzRevision[], over: Partial<AzAppSummary> = {}): AzAppSummary => ({
  id: "/subscriptions/0000/resourceGroups/rg/providers/Microsoft.App/containerApps/ca-api",
  name: "ca-api",
  role: "api",
  latestRevision: revisions[0]?.name ?? "",
  runningStatus: "Running",
  fqdn: null,
  revisions,
  ...over,
});

const env = (over: Partial<AzEnvOverview> = {}): AzEnvOverview => ({
  name: "nonprod",
  label: "Nonprod",
  prod: false,
  resourceGroups: ["rg-nonprod"],
  resources: [],
  apps: [],
  health: null,
  errors: [],
  ...over,
});

const config = {
  version: 1,
  subscription: "0000",
  tenant: null,
  environments: [
    { name: "dev", label: null, resourceGroups: ["rg-dev"], subscription: null, prod: false },
    { name: "nonprod", label: "Nonprod", resourceGroups: ["rg-nonprod"], subscription: null, prod: false },
  ],
  registries: [],
  pim: { defaultHours: 2, reason: "{ticket} · {action}" },
  refreshSeconds: 30,
} as unknown as AzureConfig;

const signedIn = { kind: "signedIn", account: {}, subscriptions: [] } as unknown as AzStatus;

const health = (requests: number, failed: number, p95Ms = 200) =>
  ({ windowMinutes: 60, requests, failed, p95Ms, perMinute: [], byRole: [] }) as AzEnvOverview["health"];

describe("states", () => {
  it("puts what hurts first", () => {
    expect(worst(["healthy", "watch", "deploying"])).toBe("watch");
    expect(worst(["healthy", "failing", "waits"])).toBe("failing");
    expect(worst(["notYet", "healthy"])).toBe("healthy");
    expect(worst([])).toBe("notYet");
  });

  it("reads a revision as Container Apps reports it", () => {
    expect(revisionState(revision())).toBe("healthy");
    expect(revisionState(revision({ healthState: "Unhealthy" }))).toBe("failing");
    expect(revisionState(revision({ provisioningState: "Failed" }))).toBe("failing");
    expect(revisionState(revision({ provisioningState: "Provisioning" }))).toBe("deploying");
    expect(revisionState(revision({ runningState: "Degraded" }))).toBe("watch");
    expect(revisionState(revision({ runningState: "Stopped" }))).toBe("notYet");
  });

  it("judges an app by the revisions that take its traffic", () => {
    const old = revision({ name: "r-0", trafficWeight: 0, healthState: "Unhealthy" });
    expect(appState(app([revision(), old]))).toBe("healthy");
    expect(appState(app([revision({ healthState: "Unhealthy" }), old]))).toBe("failing");
    expect(appState(app([]))).toBe("notYet");
    expect(appState(app([revision()], { runningStatus: "Stopped" }))).toBe("notYet");
  });

  it("judges requests by their share of 5xx and their p95", () => {
    expect(healthState(null)).toBe("notYet");
    expect(healthState(health(0, 0))).toBe("healthy");
    expect(healthState(health(1000, 31))).toBe("failing");
    expect(healthState(health(1000, 3))).toBe("watch");
    expect(healthState(health(1000, 1, 1900))).toBe("watch");
    expect(healthState(health(1000, 1))).toBe("healthy");
    expect(envState(env({ apps: [app([revision()])], health: health(1000, 31) }))).toBe("failing");
  });

  it("reads a pipeline run", () => {
    expect(runState({ status: "inProgress", result: null })).toBe("deploying");
    expect(runState({ status: "completed", result: "succeeded" })).toBe("healthy");
    expect(runState({ status: "completed", result: "failed" })).toBe("failing");
    expect(runState({ status: "completed", result: "partiallySucceeded" })).toBe("watch");
    expect(runState({ status: "completed", result: "canceled" })).toBe("notYet");
  });

  it("counts states in a line", () => {
    expect(countsLine(["healthy", "healthy"])).toBe("2 of 2 healthy");
    expect(countsLine(["failing", "watch", "watch", "healthy"])).toBe("1 failing · 2 to watch");
  });
});

describe("routes", () => {
  beforeEach(() => useAzure.setState({ route: { tab: "system" }, trail: [] }));

  it("keeps the tab marked over the pages reached from it", () => {
    const trace: AzureRoute = { page: "trace", env: "nonprod", operationId: "op-1" };
    expect(tabOfRoute({ tab: "alerts" }, [])).toBe("alerts");
    expect(tabOfRoute(trace, [{ tab: "alerts" }, { page: "app", env: "nonprod", name: "api" }])).toBe("alerts");
    expect(tabOfRoute(trace, [])).toBe("system");
  });

  it("goes back along the trail, and a tab starts a new one", () => {
    go({ tab: "environments" });
    go({ page: "app", env: "nonprod", name: "api" });
    go({ page: "trace", env: "nonprod", operationId: "op-1" });
    expect(useAzure.getState().trail).toHaveLength(2);
    back();
    expect(useAzure.getState().route).toEqual({ page: "app", env: "nonprod", name: "api" });
    back();
    expect(useAzure.getState().route).toEqual({ tab: "environments" });
    go({ page: "bus", env: "dev" });
    go({ tab: "cost" });
    expect(useAzure.getState().trail).toEqual([]);
  });
});

describe("selectors", () => {
  it("says what is missing before the view can show anything", () => {
    expect(phaseOf({ status: undefined, config: undefined, problem: null })).toBe("reading");
    expect(phaseOf({ status: undefined, config: undefined, problem: "no az" })).toBe("problem");
    expect(phaseOf({ status: { kind: "missing" }, config: null, problem: null })).toBe("missing");
    expect(phaseOf({ status: { kind: "notSignedIn", message: "run az login" }, config, problem: null })).toBe(
      "signedOut",
    );
    expect(phaseOf({ status: signedIn, config: null, problem: null })).toBe("firstRun");
    expect(phaseOf({ status: signedIn, config, problem: null })).toBe("ready");
  });

  it("shows the environment picked while the config has it", () => {
    expect(currentEnv({ env: null, config })).toBe("dev");
    expect(currentEnv({ env: "nonprod", config })).toBe("nonprod");
    expect(currentEnv({ env: "gone", config })).toBe("dev");
    expect(currentEnv({ env: null, config: null })).toBeNull();
  });

  it("finds what fires and what waits", () => {
    const alerts = {
      fired: [
        { condition: "Fired", state: "New" },
        { condition: "Fired", state: "Closed" },
        { condition: "Resolved", state: "New" },
      ],
      rules: [],
    } as unknown as AzAlerts;
    expect(firing(alerts)).toHaveLength(1);
    const approvals = [{ status: "pending" }, { status: "approved" }] as AdoApproval[];
    expect(waitingApprovals(approvals)).toHaveLength(1);
  });

  it("puts what fails or waits on the dot of the view", () => {
    const read = <T>(value: T) => ({ value, error: null, at: 1, busy: false });
    const overview = read({
      environments: [env({ apps: [app([revision({ healthState: "Unhealthy" })])] })],
      fetchedAt: "",
    });
    const alerts = read({ fired: [{ condition: "fired", state: "new" }], rules: [] } as unknown as AzAlerts);
    const approvals = read([{ status: "pending" }, { status: "pending" }] as AdoApproval[]);
    expect(azureNews({ config: null, status: signedIn, overview, alerts, approvals })).toBeNull();
    expect(azureNews({ config, status: signedIn, overview, alerts, approvals })).toBe(
      "Nonprod: one app failing · One alert fires · 2 approvals wait for you",
    );
    const calm = read({ environments: [env({ apps: [app([revision()])] })], fetchedAt: "" });
    expect(
      azureNews({ config, status: signedIn, overview: calm, alerts: read(null), approvals: read(null) }),
    ).toBeNull();
  });
});
