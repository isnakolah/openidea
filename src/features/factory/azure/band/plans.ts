/**
 * "Make an alert…": an alert rule built from what the person looks at (a role's 5xx share or p95 on
 * the map), as the exact `az monitor` command. Like every change, it is shown first and runs in the
 * terminal after a yes. Pure.
 */
import { tx } from "@/platform/i18n";
import { commandLine, type AzPlan } from "../plans";

export type AlertMeasure = "failureShare" | "p95" | "averageDuration";

export interface AlertTarget {
  /** The Application Insights component's resource id: the rule's scope. */
  scope: string;
  /** Where the rule is made: the component's resource group. */
  resourceGroup: string;
  location?: string | null;
  subscription?: string | null;
  /** `cloud_RoleName` of the role. */
  role: string;
  /** How the role is named on the map: `api`. */
  roleLabel: string;
  /** The environment, for the rule's name. */
  env: string;
}

export interface AlertSpec {
  measure: AlertMeasure;
  /** Percent for a share, milliseconds for a time. */
  threshold: number;
  /** The window each check looks at, in minutes. */
  windowMinutes: number;
  /** 0 (critical) to 4 (verbose). */
  severity: number;
}

const subscriptionArgs = (subscription?: string | null) => (subscription ? ["--subscription", subscription] : []);

/** A rule name Azure accepts: letters, digits and hyphens, at most 80. */
export function ruleName(target: AlertTarget, measure: AlertMeasure): string {
  const what = measure === "failureShare" ? "5xx-share" : measure === "p95" ? "p95" : "avg-duration";
  return `${target.env}-${target.roleLabel || target.role}-${what}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

const kqlString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** The query a log alert runs: one value per 5 minutes for the role. */
export function alertQuery(role: string, measure: Exclude<AlertMeasure, "averageDuration">): string {
  const where = `requests | where cloud_RoleName == ${kqlString(role)}`;
  return measure === "failureShare"
    ? `${where} | summarize share = 100.0 * countif(toint(resultCode) >= 500) / count() by bin(timestamp, 5m)`
    : `${where} | summarize p95 = percentile(duration, 95) by bin(timestamp, 5m)`;
}

function check(spec: AlertSpec) {
  if (!(spec.threshold > 0)) throw new Error("The threshold must be above 0");
  if (!Number.isInteger(spec.severity) || spec.severity < 0 || spec.severity > 4)
    throw new Error("The severity is 0 to 4");
  if (!(spec.windowMinutes >= 1)) throw new Error("The window is at least a minute");
}

const thresholdText = (spec: AlertSpec): string =>
  spec.measure === "failureShare" ? `${spec.threshold}%` : `${spec.threshold} ms`;

/** A log alert (`az monitor scheduled-query create`) for the 5xx share or the p95 of a role. */
export function queryAlertPlan(target: AlertTarget, spec: AlertSpec & { measure: "failureShare" | "p95" }): AzPlan {
  check(spec);
  const name = ruleName(target, spec.measure);
  const column = spec.measure === "failureShare" ? "share" : "p95";
  const placeholder = spec.measure === "failureShare" ? "Failures" : "Slow";
  const args = [
    "monitor",
    "scheduled-query",
    "create",
    "--name",
    name,
    "--resource-group",
    target.resourceGroup,
    "--scopes",
    target.scope,
    "--condition",
    `max ${column} from '${placeholder}' > ${spec.threshold}`,
    "--condition-query",
    `${placeholder}=${alertQuery(target.role, spec.measure)}`,
    "--window-size",
    `${spec.windowMinutes}m`,
    "--evaluation-frequency",
    "5m",
    "--severity",
    String(spec.severity),
    "--description",
    spec.measure === "failureShare"
      ? `5xx share of ${target.roleLabel} in ${target.env} above ${spec.threshold}%`
      : `p95 of ${target.roleLabel} in ${target.env} above ${spec.threshold} ms`,
    ...(target.location ? ["--location", target.location] : []),
    ...subscriptionArgs(target.subscription),
  ];
  const what = spec.measure === "failureShare" ? tx("5xx share") : tx("p95");
  const role = target.roleLabel;
  const limit = thresholdText(spec);
  return {
    program: "az",
    args,
    display: commandLine("az", args),
    summary: tx`Make an alert when the ${what} of ${role} goes above ${limit}`,
    undo: commandLine("az", [
      "monitor",
      "scheduled-query",
      "delete",
      "--name",
      name,
      "--resource-group",
      target.resourceGroup,
      "--yes",
      ...subscriptionArgs(target.subscription),
    ]),
  };
}

/** A metric alert (`az monitor metrics alert create`) on the role's average response time. */
export function metricAlertPlan(target: AlertTarget, spec: AlertSpec & { measure: "averageDuration" }): AzPlan {
  check(spec);
  const name = ruleName(target, spec.measure);
  const args = [
    "monitor",
    "metrics",
    "alert",
    "create",
    "--name",
    name,
    "--resource-group",
    target.resourceGroup,
    "--scopes",
    target.scope,
    "--condition",
    `avg requests/duration > ${spec.threshold} where cloud/roleName includes ${target.role}`,
    "--window-size",
    `${spec.windowMinutes}m`,
    "--evaluation-frequency",
    "1m",
    "--severity",
    String(spec.severity),
    "--description",
    `Average response time of ${target.roleLabel} in ${target.env} above ${spec.threshold} ms`,
    ...subscriptionArgs(target.subscription),
  ];
  const role = target.roleLabel;
  const limit = thresholdText(spec);
  return {
    program: "az",
    args,
    display: commandLine("az", args),
    summary: tx`Make an alert when the average response time of ${role} goes above ${limit}`,
    undo: commandLine("az", [
      "monitor",
      "metrics",
      "alert",
      "delete",
      "--name",
      name,
      "--resource-group",
      target.resourceGroup,
      ...subscriptionArgs(target.subscription),
    ]),
  };
}

/** The plan for `spec`, whichever command it needs. */
export const alertPlan = (target: AlertTarget, spec: AlertSpec): AzPlan =>
  spec.measure === "averageDuration"
    ? metricAlertPlan(target, { ...spec, measure: "averageDuration" })
    : queryAlertPlan(target, { ...spec, measure: spec.measure });

/** A threshold to start from: a little above what the role does now, never below a sane floor. */
export function suggestedThreshold(measure: AlertMeasure, now: { share: number; p95: number }): number {
  if (measure === "failureShare") return Math.max(1, Math.ceil(now.share * 100 * 2));
  const base = Math.max(500, now.p95 * 1.5);
  return Math.ceil(base / 100) * 100;
}

/** The subscription and resource group of a resource id. */
export function scopeParts(id: string): { subscription: string | null; resourceGroup: string | null } {
  const m = /^\/subscriptions\/([^/]+)\/resourceGroups\/([^/]+)/i.exec(id);
  return { subscription: m?.[1] ?? null, resourceGroup: m?.[2] ?? null };
}
