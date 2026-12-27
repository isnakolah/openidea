/**
 * Fired alerts in groups, so two hundred of them still read: one group per rule and environment,
 * with its count, the worst severity, since when and on what; prod and the worst first. What a
 * silence covers, and what one would silence. Pure: times come in as arguments.
 */
import type { AzAlertRule, AzFiredAlert, AzSilence, AzureEnvironment } from "@/platform/ipc";
import { timeOf } from "../pages/numbers";
import { severityRank } from "../pages/waiting";
import type { SilenceTarget } from "./plans";

export interface FiringGroup {
  /** `rule name\nenvironment`. */
  key: string;
  rule: string;
  env: string | null;
  prod: boolean;
  alerts: AzFiredAlert[];
  /** The worst severity of its alerts. */
  severity: string;
  /** When the first of them started; `null` when none says. */
  since: number | null;
  acknowledged: number;
  /** What they fire on, distinct, the most frequent first. */
  targets: string[];
  /** The rules of that name in that environment. */
  ruleIds: string[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const isAcknowledged = (a: AzFiredAlert) => a.state.toLowerCase() === "acknowledged";

/** The alerts that fire, by rule name and environment: prod first, then the worst severity, the most alerts and the name. */
export function firingGroups(
  fires: readonly AzFiredAlert[],
  rules: readonly AzAlertRule[],
  envs: readonly Pick<AzureEnvironment, "name" | "prod">[],
): FiringGroup[] {
  const groups = new Map<string, FiringGroup>();
  for (const a of fires) {
    const env = a.environment ?? null;
    const key = `${a.name.trim().toLowerCase()}\n${env ?? ""}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        rule: a.name,
        env,
        prod: !!envs.find((e) => e.name === env)?.prod,
        alerts: [],
        severity: a.severity,
        since: null,
        acknowledged: 0,
        targets: [],
        ruleIds: rules.filter((r) => same(r.name, a.name) && (r.environment ?? null) === env).map((r) => r.id),
      };
      groups.set(key, g);
    }
    g.alerts.push(a);
    if (severityRank(a.severity) < severityRank(g.severity)) g.severity = a.severity;
    const at = timeOf(a.startedAt);
    if (at !== null && (g.since === null || at < g.since)) g.since = at;
    if (isAcknowledged(a)) g.acknowledged++;
  }
  for (const g of groups.values()) {
    const counts = new Map<string, number>();
    for (const a of g.alerts) counts.set(a.target, (counts.get(a.target) ?? 0) + 1);
    g.targets = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([t]) => t);
    g.alerts.sort(
      (x, y) =>
        severityRank(x.severity) - severityRank(y.severity) || (timeOf(y.startedAt) ?? 0) - (timeOf(x.startedAt) ?? 0),
    );
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.prod) - Number(a.prod) ||
      severityRank(a.severity) - severityRank(b.severity) ||
      b.alerts.length - a.alerts.length ||
      a.rule.localeCompare(b.rule),
  );
}

/** The groups whose rule, environment, severity or targets have every word of `text`. */
export function filterGroups(groups: readonly FiringGroup[], text: string): FiringGroup[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...groups];
  return groups.filter((g) => {
    const said = [g.rule, g.env ?? "", g.severity, ...g.targets].join(" ").toLowerCase();
    return words.every((w) => said.includes(w));
  });
}

/** The groups by environment, in the config's order, then the ones without one. */
export function byEnv(
  groups: readonly FiringGroup[],
  envs: readonly string[],
): { env: string | null; groups: FiringGroup[] }[] {
  const out = new Map<string | null, FiringGroup[]>();
  for (const g of groups) out.set(g.env, [...(out.get(g.env) ?? []), g]);
  const rank = (env: string | null) =>
    env === null ? envs.length + 1 : envs.includes(env) ? envs.indexOf(env) : envs.length;
  return [...out.entries()].sort(([a], [b]) => rank(a) - rank(b)).map(([env, list]) => ({ env, groups: list }));
}

/** The scopes of an environment: its resource groups. */
export function envScopes(
  env: Pick<AzureEnvironment, "resourceGroups" | "subscription">,
  subscription: string,
): string[] {
  const sub = env.subscription || subscription;
  return env.resourceGroups.map((g) => `/subscriptions/${sub}/resourceGroups/${g}`);
}

/** What silencing `groups` (all of one environment) needs; `null` without an environment. */
export function silenceTargetOf(
  groups: readonly Pick<FiringGroup, "rule" | "ruleIds">[],
  env: Pick<AzureEnvironment, "name" | "resourceGroups" | "subscription"> | undefined,
  subscription: string,
  label: string,
  ticket: string | null = null,
): SilenceTarget | null {
  if (!env || !env.resourceGroups.length || !groups.length) return null;
  const ids = groups.flatMap((g) => g.ruleIds);
  // A rule whose id is not known is named; a silence by name and by id cannot be mixed in one rule.
  const allKnown = groups.every((g) => g.ruleIds.length > 0);
  return {
    scopes: envScopes(env, subscription),
    ruleIds: allKnown ? [...new Set(ids)] : [],
    ruleNames: allKnown ? [] : [...new Set(groups.map((g) => g.rule))],
    resourceGroup: env.resourceGroups[0]!,
    subscription: env.subscription || subscription,
    label,
    ticket,
  };
}

/** A silence is on at `now`: enabled, started and not ended (a time without a zone is read as UTC). */
export function silenceOn(s: Pick<AzSilence, "enabled" | "startsAt" | "endsAt" | "action">, now: number): boolean {
  if (!s.enabled || s.action.toLowerCase() !== "removeallactiongroups") return false;
  const start = timeOf(s.startsAt);
  const end = timeOf(s.endsAt);
  return (start === null || start <= now) && (end === null || end > now);
}

/** It has not started yet. */
export const silenceLater = (s: Pick<AzSilence, "enabled" | "startsAt">, now: number): boolean => {
  const start = timeOf(s.startsAt);
  return s.enabled && start !== null && start > now;
};

/** The silence that is on now and covers a group: its scopes hold the group's environment and its conditions match its rule. */
export function silenceOf(
  silences: readonly AzSilence[],
  group: Pick<FiringGroup, "rule" | "env" | "ruleIds">,
  now: number,
): AzSilence | null {
  return (
    silences.find((s) => {
      if (!silenceOn(s, now) || (s.environment !== null && s.environment !== group.env)) return false;
      return s.conditions.every((c) => {
        const field = c.field.toLowerCase();
        const equals = c.operator.toLowerCase() === "equals";
        if (field === "alertruleid") return equals && c.values.some((v) => group.ruleIds.some((id) => same(id, v)));
        if (field === "alertrulename") return equals && c.values.some((v) => same(v, group.rule));
        // Other conditions (severity, resource type…) are not judged here: say it is covered only without them.
        return false;
      });
    }) ?? null
  );
}

/** Alerts that resolved or were closed, by rule and environment, the newest first, with counts. */
export function quietGroups(
  alerts: readonly AzFiredAlert[],
): { key: string; rule: string; env: string | null; count: number; last: AzFiredAlert; closed: number }[] {
  const groups = new Map<
    string,
    { key: string; rule: string; env: string | null; count: number; last: AzFiredAlert; closed: number }
  >();
  for (const a of alerts) {
    const key = `${a.name.trim().toLowerCase()}\n${a.environment ?? ""}`;
    const g = groups.get(key);
    const closed = a.state.toLowerCase() === "closed" ? 1 : 0;
    if (!g) groups.set(key, { key, rule: a.name, env: a.environment ?? null, count: 1, last: a, closed });
    else {
      g.count++;
      g.closed += closed;
      if ((timeOf(a.startedAt) ?? 0) > (timeOf(g.last.startedAt) ?? 0)) g.last = a;
    }
  }
  return [...groups.values()].sort((a, b) => (timeOf(b.last.startedAt) ?? 0) - (timeOf(a.last.startedAt) ?? 0));
}
