/**
 * What the pages group and order: what waits for the person, alerts by environment, rules across
 * environments, approvals at the gates between environments, and the kinds of the activity log.
 * Pure: times come in as arguments.
 */
import { tx } from "@/platform/i18n";
import type { AdoApproval, AzActivity, AzAlertRule, AzAlertRuleKind, AzFiredAlert, AzRole } from "@/platform/ipc";
import { duration } from "../../shared/format";
import type { AzState } from "../parts/Mark";
import type { AzureRoute } from "../store";
import { leftUntil, timeOf } from "./numbers";

const MINUTE = 60_000;

/** Roles that end this soon are said to wait for the person. */
export const ENDING_SOON_MS = 30 * MINUTE;

/** Sev0 first; an unknown severity last. */
export const severityRank = (severity: string): number => {
  const m = /^sev\s*(\d)$/i.exec(severity.trim());
  return m ? Number(m[1]) : 9;
};

/** Active roles that end within `within` of `now`, the soonest first. */
export function rolesEndingSoon(roles: readonly AzRole[], now: number, within = ENDING_SOON_MS): AzRole[] {
  return roles
    .filter((r) => {
      const left = leftUntil(r.endAt, now);
      return left !== null && left > 0 && left <= within;
    })
    .sort((a, b) => (timeOf(a.endAt) ?? 0) - (timeOf(b.endAt) ?? 0));
}

/** One row of Waiting for you. */
export interface Wait {
  key: string;
  state: AzState;
  title: string;
  detail: string;
  route: AzureRoute;
}

interface WaitsInput {
  /** Alerts that fire now. */
  firing: readonly AzFiredAlert[];
  /** Approvals nobody gave yet. */
  approvals: readonly AdoApproval[];
  /** Active roles. */
  roles: readonly AzRole[];
  /** An environment's name as the person reads it. */
  label: (env: string) => string;
  now: number;
}

/** What waits for the person, what hurts first: alerts by severity, approvals oldest first, then roles that end. */
export function waitsOf({ firing, approvals, roles, label, now }: WaitsInput): Wait[] {
  const alerts = [...firing]
    .sort(
      (a, b) =>
        severityRank(a.severity) - severityRank(b.severity) || (timeOf(a.startedAt) ?? 0) - (timeOf(b.startedAt) ?? 0),
    )
    .map((a): Wait => {
      const since = timeOf(a.startedAt);
      const where = a.environment ? label(a.environment) : null;
      return {
        key: `alert ${a.id}`,
        state: "failing",
        title: where ? tx`${a.name} · ${where}` : a.name,
        detail: since === null ? a.severity : tx`${a.severity} · fires for ${duration(now - since)}`,
        route: { tab: "alerts" },
      };
    });
  const asked = [...approvals]
    .sort((a, b) => (timeOf(a.createdOn) ?? 0) - (timeOf(b.createdOn) ?? 0))
    .map((a): Wait => {
      const since = timeOf(a.createdOn);
      const name = [a.pipelineName, a.stageName].filter(Boolean).join(" · ") || a.id;
      return {
        key: `approval ${a.id}`,
        state: "waits",
        title: tx`Approve ${name}`,
        detail:
          since === null ? tx("Azure DevOps approval") : tx`Azure DevOps approval · waits ${duration(now - since)}`,
        route: { tab: "environments" },
      };
    });
  const ending = rolesEndingSoon(roles, now).map((r): Wait => ({
    key: `role ${r.id}`,
    state: "watch",
    title: tx`${r.roleName} on ${r.scopeName}`,
    detail: tx`Ends in ${duration(leftUntil(r.endAt, now) ?? 0)}`,
    route: { tab: "access" },
  }));
  return [...alerts, ...asked, ...ending];
}

/** Fired alerts by environment: in the config's order, then environments it does not name, then none. */
export function alertsByEnv(
  alerts: readonly AzFiredAlert[],
  envs: readonly string[],
): { env: string | null; alerts: AzFiredAlert[] }[] {
  const groups = new Map<string | null, AzFiredAlert[]>();
  for (const a of alerts) {
    const key = a.environment ?? null;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const rank = (env: string | null) =>
    env === null ? envs.length + 1 : envs.includes(env) ? envs.indexOf(env) : envs.length;
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a ?? "").localeCompare(b ?? ""))
    .map(([env, list]) => ({
      env,
      alerts: list.sort(
        (x, y) =>
          severityRank(x.severity) - severityRank(y.severity) ||
          (timeOf(y.startedAt) ?? 0) - (timeOf(x.startedAt) ?? 0),
      ),
    }));
}

export type RuleCellState = "firing" | "quiet" | "off";

export interface RuleRow {
  name: string;
  kind: AzAlertRuleKind;
  description: string | null;
  severity: string;
  window: string | null;
  frequency: string | null;
  /** By environment, in the order asked; `null` where the environment has no such rule. */
  cells: ({ rule: AzAlertRule; state: RuleCellState; firing: number } | null)[];
  /** Rules without an environment. */
  elsewhere: AzAlertRule[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** How names shorten an environment's: `ca-api-np-eus` is in nonprod. */
const ENV_SHORT: Record<string, string[]> = {
  dev: ["d", "development"],
  test: ["t", "tst"],
  staging: ["stg", "s"],
  uat: ["u"],
  nonprod: ["np", "nprd", "nonprd"],
  prod: ["p", "prd", "production"],
};

/**
 * A rule's name without its environment's: `alert-api-errors-prod` in prod is `alert-api-errors`,
 * so that the copies of one rule share a row. The environment counts as a whole word only.
 */
function sharedName(rule: AzAlertRule): string {
  const name = rule.name.trim();
  const env = rule.environment?.toLowerCase();
  if (!env) return name;
  const words = [env, ...(ENV_SHORT[env] ?? [])];
  const parts = name.split(/([-_.\s]+)/);
  const at = parts.findIndex((p) => words.includes(p.toLowerCase()));
  if (at < 0) return name;
  // The word goes with the separator before it, or after it when it comes first.
  const from = at > 0 ? at - 1 : at;
  const to = at > 0 ? at + 1 : at + 2;
  const left = [...parts.slice(0, from), ...parts.slice(to)].join("");
  return left || name;
}

/** The rules by name, one cell per environment: firing, quiet or off. Rows that fire come first. */
export function ruleRows(
  rules: readonly AzAlertRule[],
  firing: readonly AzFiredAlert[],
  envs: readonly string[],
): RuleRow[] {
  const byName = new Map<string, AzAlertRule[]>();
  for (const r of rules) {
    const key = sharedName(r).toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), r]);
  }
  const rows = [...byName.values()].map((list): RuleRow => {
    const first = list[0]!;
    const name = list.length > 1 ? sharedName(first) : first.name;
    const cells = envs.map((env) => {
      const rule = list.find((r) => r.environment === env);
      if (!rule) return null;
      const fires = firing.filter((a) => a.environment === env && same(a.name, rule.name)).length;
      const state: RuleCellState = fires > 0 ? "firing" : rule.enabled ? "quiet" : "off";
      return { rule, state, firing: fires };
    });
    return {
      name,
      kind: first.kind,
      description: list.find((r) => r.description)?.description ?? null,
      severity: first.severity,
      window: first.window,
      frequency: first.frequency,
      cells,
      elsewhere: list.filter((r) => !r.environment || !envs.includes(r.environment)),
    };
  });
  const fires = (row: RuleRow) => row.cells.some((c) => c?.state === "firing");
  return rows.sort((a, b) => Number(fires(b)) - Number(fires(a)) || a.name.localeCompare(b.name));
}

const words = (text: string | null | undefined) =>
  (text ?? "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Pending approvals at the gates of the promotion path: `gates[i]` waits before `envs[i + 1]`.
 * An approval belongs to the environment its stage (or else its pipeline) names as a word; the
 * rest, and those before the first environment, are `other`.
 */
export function approvalsByGate(
  approvals: readonly AdoApproval[],
  envs: readonly { name: string; label?: string | null }[],
): { gates: AdoApproval[][]; other: AdoApproval[] } {
  const gates: AdoApproval[][] = envs.slice(1).map(() => []);
  const other: AdoApproval[] = [];
  const indexIn = (text: string | null) => {
    const said = words(text);
    // The last match wins: "dev to prod" is a gate into prod.
    let found = -1;
    envs.forEach((env, i) => {
      const names = [env.name, env.label].flatMap((n) => (n ? [n.toLowerCase()] : []));
      if (names.some((n) => said.includes(n))) found = i;
    });
    return found;
  };
  for (const a of approvals) {
    const byStage = indexIn(a.stageName);
    const at = byStage >= 0 ? byStage : indexIn(a.pipelineName);
    if (at >= 1) gates[at - 1]!.push(a);
    else other.push(a);
  }
  return { gates, other };
}

export type ActivityKind = "deploy" | "config" | "data" | "access" | "other";

/** What kind of change an activity log entry is, by the type of its resource. */
export function activityKind(entry: Pick<AzActivity, "resourceType" | "operation">): ActivityKind {
  const type = `${entry.resourceType} ${entry.operation}`.toLowerCase();
  if (type.includes("microsoft.authorization")) return "access";
  if (
    type.includes("microsoft.app/") ||
    type.includes("microsoft.containerregistry") ||
    type.includes("microsoft.web/")
  )
    return "deploy";
  if (type.includes("microsoft.appconfiguration") || type.includes("microsoft.keyvault")) return "config";
  if (
    type.includes("microsoft.dbforpostgresql") ||
    type.includes("microsoft.servicebus") ||
    type.includes("microsoft.cache") ||
    type.includes("microsoft.storage")
  )
    return "data";
  return "other";
}

/** The state an activity log entry's status shows: a failure fails, the rest has no mark. */
export function activityState(entry: Pick<AzActivity, "status" | "level">): AzState | null {
  const status = entry.status.toLowerCase();
  if (status === "failed" || entry.level.toLowerCase() === "error") return "failing";
  if (status === "started" || status === "accepted" || status === "in progress") return "deploying";
  return null;
}

/** Entries of several environments in one list, newest first. */
export function mergeActivity<T extends { at: string }>(lists: readonly (readonly T[])[], limit: number): T[] {
  return lists
    .flat()
    .sort((a, b) => (timeOf(b.at) ?? 0) - (timeOf(a.at) ?? 0))
    .slice(0, limit);
}
