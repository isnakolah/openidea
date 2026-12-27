import { describe, expect, it } from "vitest";
import type { AdoApproval, AzAlertRule, AzFiredAlert, AzRole } from "@/platform/ipc";
import {
  activityKind,
  activityState,
  alertsByEnv,
  approvalsByGate,
  mergeActivity,
  rolesEndingSoon,
  ruleRows,
  severityRank,
  waitsOf,
} from "./waiting";

const NOW = Date.UTC(2026, 11, 26, 10, 58);
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

const alert = (id: string, extra: Partial<AzFiredAlert> = {}): AzFiredAlert => ({
  id,
  name: "HTTP 5xx",
  severity: "Sev1",
  state: "new",
  condition: "fired",
  startedAt: at(14),
  target: "ca-np-api",
  targetType: "Microsoft.App/containerApps",
  environment: "nonprod",
  description: null,
  ...extra,
});

const approval = (id: string, extra: Partial<AdoApproval> = {}): AdoApproval => ({
  id,
  status: "pending",
  pipelineName: "build-deploy-code-bff",
  runId: 51904,
  stageName: "Deploy_prod",
  createdOn: at(157),
  instructions: null,
  minRequiredApprovers: 1,
  approvers: [],
  ...extra,
});

const role = (id: string, endsIn: number | null): AzRole => ({
  id,
  scope: "/subscriptions/0/resourceGroups/rg-np",
  scopeName: "rg-np",
  roleDefinitionId: "contributor",
  roleName: "Contributor",
  principalId: "me",
  eligibilityScheduleId: endsIn === null ? null : "elig",
  startAt: at(20),
  endAt: endsIn === null ? null : new Date(NOW + endsIn * 60_000).toISOString(),
  memberType: "Direct",
});

const rule = (name: string, environment: string | null, enabled = true): AzAlertRule => ({
  id: `${name}-${environment}`,
  name,
  kind: "log",
  enabled,
  severity: "Sev1",
  description: null,
  scopes: [],
  environment,
  frequency: "PT5M",
  window: "PT1H",
});

describe("severityRank", () => {
  it("puts Sev0 first and anything unknown last", () => {
    expect(severityRank("Sev0")).toBe(0);
    expect(severityRank("sev3")).toBe(3);
    expect(severityRank("")).toBe(9);
  });
});

describe("rolesEndingSoon", () => {
  it("keeps the roles that end within half an hour, the soonest first", () => {
    const roles = [role("later", 25), role("soon", 5), role("hours", 120), role("forever", null), role("over", -5)];
    expect(rolesEndingSoon(roles, NOW).map((r) => r.id)).toEqual(["soon", "later"]);
  });
});

describe("waitsOf", () => {
  it("lists alerts by severity, then approvals oldest first, then roles that end", () => {
    const waits = waitsOf({
      firing: [alert("a", { severity: "Sev2" }), alert("b", { severity: "Sev0", name: "App errors" })],
      approvals: [approval("new", { createdOn: at(5) }), approval("old")],
      roles: [role("r", 10), role("long", 200)],
      label: (env) => env.toUpperCase(),
      now: NOW,
    });
    expect(waits.map((w) => w.key)).toEqual(["alert b", "alert a", "approval old", "approval new", "role r"]);
    expect(waits[0]).toMatchObject({ state: "failing", title: "App errors · NONPROD", route: { tab: "alerts" } });
    expect(waits[2]).toMatchObject({ state: "waits", title: "Approve build-deploy-code-bff · Deploy_prod" });
    expect(waits[2]!.detail).toContain("2 h 37 min");
    expect(waits[4]).toMatchObject({ state: "watch", title: "Contributor on rg-np", detail: "Ends in 10 min" });
  });
});

describe("alertsByEnv", () => {
  it("groups in the config's order, unknown environments after, none last", () => {
    const groups = alertsByEnv(
      [
        alert("1", { environment: null }),
        alert("2", { environment: "prod" }),
        alert("3", { environment: "nonprod", severity: "Sev3" }),
        alert("4", { environment: "sandbox" }),
        alert("5", { environment: "nonprod", severity: "Sev0" }),
      ],
      ["dev", "nonprod", "prod"],
    );
    expect(groups.map((g) => g.env)).toEqual(["nonprod", "prod", "sandbox", null]);
    expect(groups[0]!.alerts.map((a) => a.id)).toEqual(["5", "3"]);
  });
});

describe("ruleRows", () => {
  it("puts one rule's environments side by side, the firing rows first", () => {
    const rows = ruleRows(
      [
        rule("App silent", "dev"),
        rule("App silent", "nonprod"),
        rule("HTTP 5xx", "dev"),
        rule("HTTP 5xx", "nonprod"),
        rule("HTTP 5xx", "prod", false),
        rule("Shared", null),
      ],
      [alert("x"), alert("y")],
      ["dev", "nonprod", "prod"],
    );
    expect(rows.map((r) => r.name)).toEqual(["HTTP 5xx", "App silent", "Shared"]);
    expect(rows[0]!.cells.map((c) => c?.state ?? null)).toEqual(["quiet", "firing", "off"]);
    expect(rows[0]!.cells[1]!.firing).toBe(2);
    expect(rows[1]!.cells.map((c) => c?.state ?? null)).toEqual(["quiet", "quiet", null]);
    expect(rows[2]!.elsewhere).toHaveLength(1);
  });

  it("shares a row among the copies of a rule named for each environment", () => {
    const rows = ruleRows(
      [
        rule("alert-app-errors-dev", "dev"),
        rule("alert-app-errors-nonprod", "nonprod"),
        rule("alert-app-errors-prod", "prod"),
        rule("prod-db-cpu", "prod"),
        rule("alert-only-dev", "dev"),
        rule("exception-alert-d-eus", "dev"),
        rule("exception-alert-np-eus", "nonprod"),
      ],
      [],
      ["dev", "nonprod", "prod"],
    );
    expect(rows.map((r) => r.name)).toEqual([
      "alert-app-errors",
      "alert-only-dev",
      "exception-alert-eus",
      "prod-db-cpu",
    ]);
    expect(rows[0]!.cells.map((c) => c?.rule.name ?? null)).toEqual([
      "alert-app-errors-dev",
      "alert-app-errors-nonprod",
      "alert-app-errors-prod",
    ]);
  });
});

describe("approvalsByGate", () => {
  const envs = [{ name: "dev" }, { name: "nonprod" }, { name: "prod", label: "Production" }];

  it("puts an approval at the gate into the environment its stage names", () => {
    const { gates, other } = approvalsByGate(
      [
        approval("p"),
        approval("np", { stageName: "Deploy nonprod" }),
        approval("label", { stageName: "Release to Production" }),
        approval("pipeline", { stageName: "approve-promotion", pipelineName: "deploy-prod" }),
        approval("dev", { stageName: "dev" }),
        approval("none", { stageName: "approve", pipelineName: "daily-build" }),
      ],
      envs,
    );
    expect(gates.map((g) => g.map((a) => a.id))).toEqual([["np"], ["p", "label", "pipeline"]]);
    expect(other.map((a) => a.id)).toEqual(["dev", "none"]);
  });

  it("does not take prod for a word inside nonprod", () => {
    const { gates } = approvalsByGate([approval("np", { stageName: "Deploy_nonprod" })], envs);
    expect(gates[0]!.map((a) => a.id)).toEqual(["np"]);
  });
});

describe("activity", () => {
  it("tells the kind of a change by its resource type", () => {
    const kind = (resourceType: string, operation = "write") => activityKind({ resourceType, operation });
    expect(kind("Microsoft.App/containerApps")).toBe("deploy");
    expect(kind("Microsoft.AppConfiguration/configurationStores")).toBe("config");
    expect(kind("Microsoft.DBforPostgreSQL/flexibleServers")).toBe("data");
    expect(kind("Microsoft.Authorization/roleAssignments")).toBe("access");
    expect(kind("Microsoft.Network/dnszones")).toBe("other");
  });

  it("marks failures and what is still running", () => {
    expect(activityState({ status: "Failed", level: "Error" })).toBe("failing");
    expect(activityState({ status: "Started", level: "Informational" })).toBe("deploying");
    expect(activityState({ status: "Succeeded", level: "Informational" })).toBeNull();
  });

  it("merges lists newest first, up to a limit", () => {
    const merged = mergeActivity([[{ at: at(10) }, { at: at(1) }], [{ at: at(5) }]], 2);
    expect(merged.map((e) => e.at)).toEqual([at(1), at(5)]);
  });
});
