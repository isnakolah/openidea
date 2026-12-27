import { describe, expect, it } from "vitest";
import type { AdoLogPage, AzAccessEvent, AzAlertRule, AzEnvOverview, AzFiredAlert, AzSilence } from "@/platform/ipc";
import { auditByDay, filterEvents, rolesByScope, scopeLevelOf } from "./accessModel";
import { byEnv, filterGroups, firingGroups, quietGroups, silenceOf, silenceOn, silenceTargetOf } from "./alertGroups";
import { budgetShares, budgetState, movesOf, vsLastMonth } from "./costModel";
import { idleApps } from "./idle";
import { earlierRange, fromPage, lineKind, mergeTail, prepend, withoutStamp } from "./logPages";
import { copyBody, copyRule, scheduleTime, silence, silenceName, unsilence } from "./plans";
import { actionGroupIds, copyName, counterpart, differingPart, mapCopy } from "./ruleCopy";

const SUB = "00000000-0000-0000-0000-000000000001";
const RG = (g: string) => `/subscriptions/${SUB}/resourceGroups/${g}`;

const alert = (name: string, env: string | null, extra: Partial<AzFiredAlert> = {}): AzFiredAlert => ({
  id: `${name}-${env}-${Math.random()}`,
  name,
  severity: "Sev2",
  state: "new",
  condition: "fired",
  startedAt: "2026-12-26T10:44:00Z",
  target: "ca-api",
  targetType: "microsoft.app/containerapps",
  environment: env,
  description: null,
  ...extra,
});

const rule = (
  name: string,
  env: string,
  id = `${RG(`rg-${env}`)}/providers/microsoft.insights/scheduledqueryrules/${name}`,
): AzAlertRule => ({
  id,
  name,
  kind: "log",
  enabled: true,
  severity: "Sev2",
  description: null,
  scopes: [],
  environment: env,
  frequency: null,
  window: null,
});

const envs = [
  { name: "dev", prod: false, resourceGroups: ["rg-dev"], subscription: null, label: null },
  { name: "prod", prod: true, resourceGroups: ["rg-prod", "rg-prod-data"], subscription: null, label: null },
];

describe("silence plans", () => {
  const start = Date.UTC(2026, 11, 26, 10, 58, 0);

  it("writes times as az reads them, in UTC", () => {
    expect(scheduleTime(start)).toBe("2026-12-26 10:58:00");
    expect(silenceName("HTTP 5xx in nonprod!", start)).toBe("silence-http-5xx-in-nonprod-202612261058");
    expect(silenceName("", start)).toBe("silence-alerts-202612261058");
  });

  it("silences named rules in the environment's groups, and says how to undo it", () => {
    const plan = silence(
      {
        scopes: [RG("rg-prod")],
        ruleIds: ["/r/http-5xx"],
        ruleNames: [],
        resourceGroup: "rg-prod",
        subscription: SUB,
        label: "HTTP 5xx in prod",
        ticket: "ORD-812",
      },
      start,
      60,
    );
    expect(plan.args.slice(0, 3)).toEqual(["monitor", "alert-processing-rule", "create"]);
    expect(plan.args).toContain("RemoveAllActionGroups");
    const at = plan.args.indexOf("--filter-alert-rule-id");
    expect(plan.args.slice(at, at + 3)).toEqual(["--filter-alert-rule-id", "Equals", "/r/http-5xx"]);
    expect(plan.args[plan.args.indexOf("--schedule-end-datetime") + 1]).toBe("2026-12-26 11:58:00");
    expect(plan.args[plan.args.indexOf("--schedule-time-zone") + 1]).toBe("UTC");
    expect(plan.args.at(-1)).toBe(SUB);
    expect(plan.display).toContain("'2026-12-26 10:58:00'");
    expect(plan.undo).toContain("alert-processing-rule delete --name silence-http-5xx-in-prod-202612261058");
  });

  it("names rules when their ids are unknown, and never silences a whole scope", () => {
    const byName = silence(
      { scopes: [RG("rg-dev")], ruleIds: [], ruleNames: ["App errors"], resourceGroup: "rg-dev", label: "x" },
      start,
      30,
    );
    expect(byName.args).toContain("--filter-alert-rule-name");
    expect(() =>
      silence({ scopes: [RG("rg-dev")], ruleIds: [], ruleNames: [], resourceGroup: "rg-dev", label: "x" }, start, 30),
    ).toThrow();
    expect(() =>
      silence({ scopes: [], ruleIds: ["a"], ruleNames: [], resourceGroup: "rg-dev", label: "x" }, start, 30),
    ).toThrow();
  });

  it("removes a silence", () => {
    const plan = unsilence({ name: "silence-x", resourceGroup: "rg-dev", subscription: SUB });
    expect(plan.args).toEqual([
      "monitor",
      "alert-processing-rule",
      "delete",
      "--name",
      "silence-x",
      "--resource-group",
      "rg-dev",
      "--yes",
      "--subscription",
      SUB,
    ]);
  });
});

describe("alert groups", () => {
  it("groups two hundred alerts by rule and environment, prod and the worst first", () => {
    const fires = [
      ...Array.from({ length: 150 }, (_, i) => alert("App errors", "dev", { target: i % 2 ? "ca-api" : "ca-bff" })),
      ...Array.from({ length: 45 }, () => alert("HTTP 5xx", "dev", { severity: "Sev1" })),
      ...Array.from({ length: 5 }, () => alert("App errors", "prod", { state: "acknowledged" })),
    ];
    const groups = firingGroups(fires, [rule("App errors", "dev"), rule("App errors", "prod")], envs);
    expect(groups.map((g) => [g.rule, g.env, g.alerts.length])).toEqual([
      ["App errors", "prod", 5],
      ["HTTP 5xx", "dev", 45],
      ["App errors", "dev", 150],
    ]);
    expect(groups[0]!.acknowledged).toBe(5);
    expect(groups[2]!.targets).toEqual(["ca-api", "ca-bff"]);
    expect(groups[2]!.ruleIds).toHaveLength(1);
    expect(groups[1]!.ruleIds).toEqual([]);
    expect(filterGroups(groups, "5xx dev").map((g) => g.rule)).toEqual(["HTTP 5xx"]);
    expect(byEnv(groups, ["dev", "prod"]).map((g) => [g.env, g.groups.length])).toEqual([
      ["dev", 2],
      ["prod", 1],
    ]);
  });

  it("silences by id when every rule is known, else by name", () => {
    const known = silenceTargetOf([{ rule: "A", ruleIds: ["/a"] }], envs[1], SUB, "A in prod")!;
    expect(known.scopes).toEqual([RG("rg-prod"), RG("rg-prod-data")]);
    expect(known.ruleNames).toEqual([]);
    expect(known.ruleIds).toEqual(["/a"]);
    const mixed = silenceTargetOf(
      [
        { rule: "A", ruleIds: ["/a"] },
        { rule: "B", ruleIds: [] },
      ],
      envs[0],
      SUB,
      "all",
    )!;
    expect([mixed.ruleIds, mixed.ruleNames]).toEqual([[], ["A", "B"]]);
    expect(silenceTargetOf([{ rule: "A", ruleIds: [] }], undefined, SUB, "x")).toBeNull();
  });

  it("knows which silence is on and covers a group", () => {
    const now = Date.parse("2026-12-26T11:00:00Z");
    const s: AzSilence = {
      id: "s",
      name: "silence-a",
      subscription: SUB,
      resourceGroup: "rg-prod",
      action: "RemoveAllActionGroups",
      enabled: true,
      scopes: [RG("rg-prod")],
      conditions: [{ field: "AlertRuleId", operator: "Equals", values: ["/A"] }],
      startsAt: "2026-12-26T10:58:00Z",
      endsAt: "2026-12-26T11:58:00Z",
      timeZone: "UTC",
      recurring: false,
      description: null,
      createdBy: null,
      createdAt: null,
      environment: "prod",
    };
    expect(silenceOn(s, now)).toBe(true);
    expect(silenceOn(s, Date.parse("2026-12-26T12:00:00Z"))).toBe(false);
    expect(silenceOf([s], { rule: "A", env: "prod", ruleIds: ["/a"] }, now)).toBe(s);
    expect(silenceOf([s], { rule: "A", env: "dev", ruleIds: ["/a"] }, now)).toBeNull();
    expect(silenceOf([s], { rule: "B", env: "prod", ruleIds: ["/b"] }, now)).toBeNull();
    const bySeverity = { ...s, conditions: [{ field: "Severity", operator: "Equals", values: ["Sev1"] }] };
    expect(silenceOf([bySeverity], { rule: "A", env: "prod", ruleIds: ["/a"] }, now)).toBeNull();
  });

  it("counts what resolved by rule and environment", () => {
    const quiet = quietGroups([
      alert("A", "dev", { startedAt: "2026-12-25T10:00:00Z", state: "closed" }),
      alert("A", "dev", { startedAt: "2026-12-26T10:00:00Z" }),
      alert("B", "dev", { startedAt: "2026-12-24T10:00:00Z" }),
    ]);
    expect(quiet.map((q) => [q.rule, q.count, q.closed])).toEqual([
      ["A", 2, 1],
      ["B", 1, 0],
    ]);
  });
});

describe("copying a rule to another environment", () => {
  const overview = (name: string, short: string, groups: string[]): AzEnvOverview => ({
    name,
    label: name,
    prod: name === "prod",
    resourceGroups: groups,
    resources: [
      {
        id: `${RG(groups[0]!)}/providers/Microsoft.OperationalInsights/workspaces/log-orders-${short}-eus`,
        name: `log-orders-${short}-eus`,
        kind: "logAnalytics",
        type: "Microsoft.OperationalInsights/workspaces",
        location: "eastus",
        resourceGroup: groups[0]!,
      },
      {
        id: `${RG(groups[0]!)}/providers/microsoft.insights/actionGroups/ag-orders-${short}`,
        name: `ag-orders-${short}`,
        kind: "other",
        type: "microsoft.insights/actionGroups",
        location: "global",
        resourceGroup: groups[0]!,
      },
    ],
    apps: [],
    health: null,
    errors: [],
  });
  const np = overview("nonprod", "np", ["rg-np"]);
  const prod = overview("prod", "p", ["rg-p"]);

  it("finds the counterpart of each scope", () => {
    expect(counterpart(np.resources[0]!.id, np, prod, SUB)).toEqual({ id: prod.resources[0]!.id, how: "matched" });
    expect(counterpart(RG("rg-np"), np, prod, SUB)).toEqual({ id: RG("rg-p"), how: "matched" });
    const shared = "/subscriptions/x/resourceGroups/rg-shared/providers/microsoft.insights/actionGroups/ag-team";
    expect(counterpart(shared, np, prod, SUB)).toEqual({ id: shared, how: "kept" });
    const redis = `${RG("rg-np")}/providers/Microsoft.Cache/redis/redis-np`;
    expect(counterpart(redis, np, prod, SUB).how).toBe("missing");
  });

  it("names the copy for the other environment", () => {
    expect(differingPart("log-orders-np-eus", "log-orders-p-eus")).toEqual(["np", "p"]);
    expect(differingPart("a-b", "a-b-c")).toBeNull();
    expect(copyName("alert-orders-http-5xx-nonprod", "nonprod", "prod", [])).toBe("alert-orders-http-5xx-prod");
    expect(copyName("http-5xx-np", "nonprod", "prod", [["np", "p"]])).toBe("http-5xx-p");
    expect(copyName("http-5xx", "nonprod", "prod", [])).toBe("http-5xx-prod");
    const mapping = mapCopy(
      {
        id: `${RG("rg-np")}/providers/microsoft.insights/scheduledqueryrules/http-5xx-np`,
        name: "http-5xx-np",
        scopes: [np.resources[0]!.id],
        actionGroups: [np.resources[1]!.id],
      },
      np,
      prod,
      SUB,
    );
    expect(mapping.name).toBe("http-5xx-p");
    expect(mapping.resourceGroup).toBe("rg-p");
    expect(mapping.actionGroups[0]!.id).toBe(prod.resources[1]!.id);
  });

  it("puts the copy's scopes and action groups into the template", () => {
    const template = JSON.stringify({
      location: "eastus",
      kind: "LogAlert",
      properties: { scopes: ["/old"], actions: { actionGroups: ["/ag-old"], customProperties: {} }, severity: 1 },
    });
    expect(actionGroupIds("log", template)).toEqual(["/ag-old"]);
    expect(actionGroupIds("metric", JSON.stringify({ properties: { actions: [{ actionGroupId: "/m" }] } }))).toEqual([
      "/m",
    ]);
    expect(actionGroupIds("log", "not json")).toEqual([]);
    const copy = {
      name: "r-p",
      subscription: SUB,
      resourceGroup: "rg-p",
      scopes: ["/new"],
      actionGroups: ["/ag-new"],
      env: "prod",
    };
    const body = JSON.parse(copyBody({ kind: "log", template }, copy)) as {
      properties: { scopes: string[]; actions: { actionGroups: string[]; customProperties: object }; severity: number };
    };
    expect(body.properties.scopes).toEqual(["/new"]);
    expect(body.properties.actions).toEqual({ actionGroups: ["/ag-new"], customProperties: {} });
    expect(body.properties.severity).toBe(1);
    const plan = copyRule(
      {
        kind: "log",
        template,
        name: "r-np",
        resourceType: "Microsoft.Insights/scheduledQueryRules",
        apiVersion: "2023-03-15-preview",
      },
      copy,
    );
    expect(plan.args.slice(0, 5)).toEqual([
      "rest",
      "--method",
      "put",
      "--url",
      `https://management.azure.com${RG("rg-p")}/providers/Microsoft.Insights/scheduledQueryRules/r-p?api-version=2023-03-15-preview`,
    ]);
    expect(plan.undo).toContain("--method delete");
    expect(() => copyBody({ kind: "log", template: null }, copy)).toThrow();
  });
});

describe("idle apps", () => {
  const app = (name: string, extra: Partial<AzEnvOverview["apps"][number]> = {}): AzEnvOverview["apps"][number] => ({
    id: `/apps/${name}`,
    name,
    role: name.split("-").at(-1)!,
    latestRevision: "r1",
    runningStatus: "Running",
    fqdn: `${name}.example.test`,
    revisions: [
      {
        name: "r1",
        active: true,
        trafficWeight: 100,
        image: "",
        createdTime: "",
        healthState: "Healthy",
        provisioningState: "Provisioned",
        runningState: "Running",
        replicas: 1,
      },
    ],
    ...extra,
  });
  const env = (apps: AzEnvOverview["apps"]): AzEnvOverview => ({
    name: "dev",
    label: "dev",
    prod: false,
    resourceGroups: [],
    resources: [],
    apps,
    health: null,
    errors: [],
  });

  it("says why an app looks idle", () => {
    const zero = app("ca-x-worker");
    zero.revisions = zero.revisions.map((r) => ({ ...r, replicas: 0 }));
    const apps = [
      app("ca-x-api"),
      app("ca-x-bff"),
      app("ca-x-old", { runningStatus: "Stopped" }),
      zero,
      app("ca-x-jobs", { fqdn: null }),
    ];
    const found = idleApps(
      [env(apps)],
      [{ environment: "dev", read: true, roles: [{ role: "api", requests: 12 }], error: null }],
    );
    expect(found.map((f) => [f.app.name, f.why.kind])).toEqual([
      ["ca-x-bff", "noRequests"],
      ["ca-x-old", "stopped"],
      ["ca-x-worker", "noReplicas"],
    ]);
    // Without telemetry nothing is said about requests.
    const unread = idleApps([env(apps)], [{ environment: "dev", read: false, roles: [], error: null }]);
    expect(unread.some((f) => f.why.kind === "noRequests")).toBe(false);
  });
});

describe("log pages", () => {
  const page = (firstLine: number, count: number, totalLines: number, counted = true): AdoLogPage => ({
    firstLine,
    lines: Array.from({ length: count }, (_, i) => `line ${firstLine + i}`),
    totalLines,
    counted,
  });

  it("reads earlier pages until the start", () => {
    const buf = fromPage(page(2001, 1000, 3000));
    expect(earlierRange(buf, 1000)).toEqual({ start: 1001, end: 2000 });
    const more = prepend(buf, page(1001, 1000, 3000));
    expect([more.first, more.lines.length, more.lines[0]]).toEqual([1001, 2000, "line 1001"]);
    const all = prepend(more, page(1, 1000, 3000));
    expect(earlierRange(all, 1000)).toBeNull();
    expect(earlierRange(fromPage(page(1, 5, 5, false)))).toBeNull();
    // A page that does not meet the kept lines changes nothing.
    expect(prepend(buf, page(1, 10, 3000))).toBe(buf);
  });

  it("joins a newer tail where it meets", () => {
    const buf = fromPage(page(1, 100, 100));
    const grown = mergeTail(buf, page(51, 80, 130));
    expect([grown.first, grown.lines.length, grown.total, grown.lines.at(-1)]).toEqual([1, 130, 130, "line 130"]);
    const far = mergeTail(buf, page(1001, 10, 1010));
    expect([far.first, far.lines.length]).toEqual([1001, 10]);
  });

  it("knows Azure DevOps's markers", () => {
    expect(lineKind("2026-12-26T10:00:00.1234567Z ##[error]Boom")).toBe("error");
    expect(lineKind("##[warning]Hm")).toBe("warning");
    expect(lineKind("##[section]Starting: Build")).toBe("section");
    expect(lineKind("##[command]/usr/bin/dotnet build")).toBe("command");
    expect(lineKind("plain")).toBe("plain");
    expect(withoutStamp("2026-12-26T10:00:00Z hello")).toBe("hello");
  });
});

describe("access", () => {
  it("knows scope levels and puts the widest first", () => {
    expect(scopeLevelOf("/")).toBe("root");
    expect(scopeLevelOf(`/subscriptions/${SUB}`)).toBe("subscription");
    expect(scopeLevelOf(RG("rg"))).toBe("resourceGroup");
    expect(scopeLevelOf(`${RG("rg")}/providers/Microsoft.KeyVault/vaults/kv`)).toBe("resource");
    expect(scopeLevelOf("/providers/Microsoft.Management/managementGroups/mg")).toBe("managementGroup");
    const roles = rolesByScope([
      { scope: `${RG("rg")}/providers/x/y/z`, roleName: "A" },
      { scope: `/subscriptions/${SUB}`, roleName: "B" },
      { scope: RG("rg"), roleName: "C" },
    ]);
    expect(roles.map((r) => r.roleName)).toEqual(["B", "C", "A"]);
  });

  it("groups the audit by day and filters it", () => {
    const event = (at: string, caller: string): AzAccessEvent => ({
      at,
      caller,
      action: "grant",
      operation: "Create role assignment",
      status: "Succeeded",
      scope: RG("rg-dev"),
      scopeName: "rg-dev",
      environment: "dev",
      roleName: "Contributor",
      principal: "id-api",
      principalType: "ServicePrincipal",
      throughPim: false,
    });
    const days = auditByDay([
      event("2026-12-24T12:00:00", "alice"),
      event("2026-12-26T09:00:00", "bob"),
      event("2026-12-26T11:00:00", "carol"),
    ]);
    expect(days.map((d) => d.events.map((e) => e.caller))).toEqual([["carol", "bob"], ["alice"]]);
    expect(
      filterEvents(
        days.flatMap((d) => d.events),
        "contributor carol",
      ),
    ).toHaveLength(1);
  });
});

describe("cost", () => {
  it("says how a budget is doing", () => {
    expect(budgetState({ amount: 100, currentSpend: 101, forecastSpend: null })).toBe("failing");
    expect(budgetState({ amount: 100, currentSpend: 50, forecastSpend: 95 })).toBe("watch");
    expect(budgetState({ amount: 100, currentSpend: 50, forecastSpend: 80 })).toBe("healthy");
    expect(budgetState({ amount: 0, currentSpend: 5, forecastSpend: null })).toBe("notYet");
    expect(budgetShares({ amount: 200, currentSpend: 50, forecastSpend: 300 })).toEqual({ spent: 0.25, forecast: 1 });
  });

  it("splits what moved and compares with last month", () => {
    const move = (name: string, delta: number, dimension = "resource") => ({
      name,
      id: name,
      kind: "other" as const,
      dimension,
      now: 10 + delta,
      before: 10,
      delta,
    });
    const { up, down } = movesOf([move("a", 2), move("b", 9), move("c", -4), move("s", 5, "service")], "resource");
    expect([up.map((m) => m.name), down.map((m) => m.name)]).toEqual([["b", "a"], ["c"]]);
    const report = {
      daily: [
        { date: "2026-12-01", amount: 10 },
        { date: "2026-12-02", amount: 12 },
        { date: "2026-12-03", amount: 3 },
      ],
      lastMonthSameDays: 20,
    };
    expect(vsLastMonth(report, "2026-12-03")).toBeCloseTo(0.1);
    expect(vsLastMonth({ ...report, lastMonthSameDays: 0 }, "2026-12-03")).toBeNull();
  });
});
