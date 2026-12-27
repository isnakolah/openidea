import { describe, expect, it } from "vitest";
import {
  alertPlan,
  alertQuery,
  metricAlertPlan,
  queryAlertPlan,
  ruleName,
  scopeParts,
  suggestedThreshold,
  type AlertTarget,
} from "./plans";

const SCOPE = "/subscriptions/sub-1/resourceGroups/rg-orders-np/providers/microsoft.insights/components/appi-np";

const target: AlertTarget = {
  scope: SCOPE,
  resourceGroup: "rg-orders-np",
  location: "eastus",
  subscription: "sub-1",
  role: "ca-orders-np-eus-api",
  roleLabel: "api",
  env: "nonprod",
};

const argAfter = (args: readonly string[], flag: string) => args[args.indexOf(flag) + 1];

describe("ruleName", () => {
  it("is lower-case letters, digits and hyphens, at most 80", () => {
    expect(ruleName(target, "failureShare")).toBe("nonprod-api-5xx-share");
    expect(ruleName({ ...target, env: "Pre Prod!", roleLabel: "" }, "p95")).toBe("pre-prod-ca-orders-np-eus-api-p95");
    expect(ruleName({ ...target, roleLabel: "x".repeat(200) }, "averageDuration").length).toBeLessThanOrEqual(80);
  });
});

describe("alertQuery", () => {
  it("bins the role's requests by 5 minutes and quotes the role", () => {
    expect(alertQuery("api", "failureShare")).toContain('cloud_RoleName == "api"');
    expect(alertQuery("api", "failureShare")).toContain("by bin(timestamp, 5m)");
    expect(alertQuery('a"b', "p95")).toContain('cloud_RoleName == "a\\"b"');
  });
});

describe("queryAlertPlan", () => {
  it("builds az monitor scheduled-query create for the 5xx share, with its undo", () => {
    const plan = queryAlertPlan(target, { measure: "failureShare", threshold: 2, windowMinutes: 15, severity: 2 });
    expect(plan.program).toBe("az");
    expect(plan.args.slice(0, 3)).toEqual(["monitor", "scheduled-query", "create"]);
    expect(argAfter(plan.args, "--name")).toBe("nonprod-api-5xx-share");
    expect(argAfter(plan.args, "--scopes")).toBe(SCOPE);
    expect(argAfter(plan.args, "--condition")).toBe("max share from 'Failures' > 2");
    expect(argAfter(plan.args, "--condition-query")).toMatch(/^Failures=requests \| where/);
    expect(argAfter(plan.args, "--window-size")).toBe("15m");
    expect(argAfter(plan.args, "--severity")).toBe("2");
    expect(argAfter(plan.args, "--location")).toBe("eastus");
    expect(argAfter(plan.args, "--subscription")).toBe("sub-1");
    expect(plan.display.startsWith("az monitor scheduled-query create")).toBe(true);
    expect(plan.undo).toBe(
      "az monitor scheduled-query delete --name nonprod-api-5xx-share --resource-group rg-orders-np --yes --subscription sub-1",
    );
  });

  it("uses the p95 column for a slow role and leaves out what is not known", () => {
    const plan = queryAlertPlan(
      { ...target, location: null, subscription: null },
      { measure: "p95", threshold: 1200, windowMinutes: 10, severity: 3 },
    );
    expect(argAfter(plan.args, "--condition")).toBe("max p95 from 'Slow' > 1200");
    expect(plan.args).not.toContain("--location");
    expect(plan.args).not.toContain("--subscription");
  });

  it("refuses a threshold, severity or window that makes no sense", () => {
    expect(() => queryAlertPlan(target, { measure: "p95", threshold: 0, windowMinutes: 5, severity: 2 })).toThrow();
    expect(() => queryAlertPlan(target, { measure: "p95", threshold: 10, windowMinutes: 5, severity: 5 })).toThrow();
    expect(() => queryAlertPlan(target, { measure: "p95", threshold: 10, windowMinutes: 0, severity: 2 })).toThrow();
  });
});

describe("metricAlertPlan", () => {
  it("builds az monitor metrics alert create on the role's response time", () => {
    const plan = metricAlertPlan(target, { measure: "averageDuration", threshold: 800, windowMinutes: 5, severity: 3 });
    expect(plan.args.slice(0, 4)).toEqual(["monitor", "metrics", "alert", "create"]);
    expect(argAfter(plan.args, "--condition")).toBe(
      "avg requests/duration > 800 where cloud/roleName includes ca-orders-np-eus-api",
    );
    expect(plan.undo).toBe(
      "az monitor metrics alert delete --name nonprod-api-avg-duration --resource-group rg-orders-np --subscription sub-1",
    );
  });

  it("is what alertPlan picks for an average duration", () => {
    const spec = { measure: "averageDuration", threshold: 800, windowMinutes: 5, severity: 3 } as const;
    expect(alertPlan(target, spec).args).toEqual(metricAlertPlan(target, spec).args);
    expect(alertPlan(target, { ...spec, measure: "p95" }).args[1]).toBe("scheduled-query");
  });
});

describe("suggestedThreshold and scopeParts", () => {
  it("starts a little above what the role does now", () => {
    expect(suggestedThreshold("failureShare", { share: 0, p95: 0 })).toBe(1);
    expect(suggestedThreshold("failureShare", { share: 0.03, p95: 0 })).toBe(6);
    expect(suggestedThreshold("p95", { share: 0, p95: 100 })).toBe(500);
    expect(suggestedThreshold("p95", { share: 0, p95: 1010 })).toBe(1600);
  });

  it("reads the subscription and resource group of an id", () => {
    expect(scopeParts(SCOPE)).toEqual({ subscription: "sub-1", resourceGroup: "rg-orders-np" });
    expect(scopeParts("nonsense")).toEqual({ subscription: null, resourceGroup: null });
  });
});
