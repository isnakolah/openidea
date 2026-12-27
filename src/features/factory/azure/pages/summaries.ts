/**
 * What the pages say in words about environments: a headline for one, the line under it, and what
 * is wrong across all of them for the Lead's note. Built from the readings only.
 */
import { tx } from "@/platform/i18n";
import type { AzAppSummary, AzEnvOverview, AzHealth } from "@/platform/ipc";
import { appState, countsLine, envState, healthState, SLOW_P95_MS, WATCH_SHARE, type AzState } from "../parts/Mark";
import { envLabel } from "../store";
import { latency, percent, rate } from "./numbers";

const failedShare = (health: AzHealth) => (health.requests > 0 ? health.failed / health.requests : 0);

/** The revision that takes the most traffic, else the latest. */
export function servingRevision(app: AzAppSummary): string {
  const serving = [...app.revisions].filter((r) => r.active).sort((a, b) => b.trafficWeight - a.trafficWeight)[0];
  return serving?.name ?? app.latestRevision;
}

/** Replicas of the revisions that take traffic (all active ones when none says). */
export function replicasOf(app: AzAppSummary): number {
  const active = app.revisions.filter((r) => r.active);
  const serving = active.filter((r) => r.trafficWeight > 0);
  return (serving.length ? serving : active).reduce((sum, r) => sum + r.replicas, 0);
}

/** "Nonprod: the api is failing", "Dev is healthy". */
export function envHeadline(env: AzEnvOverview): string {
  const label = envLabel(env);
  const failing = env.apps.filter((a) => appState(a) === "failing");
  if (failing.length === 1) return tx`${label}: ${failing[0]!.name} is failing`;
  if (failing.length > 1) return tx`${label}: ${failing.length} apps are failing`;
  const state: AzState = envState(env);
  if (env.health && healthState(env.health) === "failing")
    return tx`${label}: ${percent(failedShare(env.health))} of requests fail`;
  switch (state) {
    case "watch":
      return tx`${label}: something to watch`;
    case "deploying":
      return tx`${label}: deploying`;
    case "notYet":
      return env.apps.length ? tx`${label}: nothing runs` : tx`${label}: no apps yet`;
    default:
      return tx`${label} is healthy`;
  }
}

/** Under the headline: the apps' states and the requests of the last hour. */
export function envSubline(env: AzEnvOverview): string {
  const said: string[] = [];
  if (env.apps.length) said.push(countsLine(env.apps.map(appState)));
  const health = env.health;
  if (health && health.requests > 0) {
    said.push(tx`${rate(health.requests / Math.max(1, health.windowMinutes))} · ${percent(failedShare(health))} 5xx`);
    said.push(tx`p95 ${latency(health.p95Ms ?? 0)}`);
  }
  const groups = env.resourceGroups.length;
  if (groups) said.push(groups === 1 ? tx("1 resource group") : tx`${groups} resource groups`);
  return said.join(" · ");
}

/** One thing that is wrong, and the app it is about when there is one. */
export interface Problem {
  env: string;
  state: AzState;
  text: string;
  app?: string;
}

/** What is wrong in each environment, the worst first. */
export function problemsOf(envs: readonly AzEnvOverview[]): Problem[] {
  const found: Problem[] = [];
  for (const env of envs) {
    const label = envLabel(env);
    for (const app of env.apps) {
      const state = appState(app);
      if (state === "failing")
        found.push({
          env: env.name,
          state,
          app: app.name,
          text: tx`${app.name} fails in ${label} (${servingRevision(app)})`,
        });
      else if (state === "watch")
        found.push({
          env: env.name,
          state,
          app: app.name,
          text: tx`${app.name} in ${label} is degraded (${servingRevision(app)})`,
        });
    }
    const health = env.health;
    if (health && health.requests > 0) {
      const share = failedShare(health);
      const state = healthState(health);
      if (state === "failing" || state === "watch") {
        if (share >= WATCH_SHARE)
          found.push({
            env: env.name,
            state,
            text: tx`${percent(share)} of requests in ${label} answer 5xx in the last ${health.windowMinutes} min`,
          });
        if ((health.p95Ms ?? 0) >= SLOW_P95_MS)
          found.push({
            env: env.name,
            state: "watch",
            text: tx`Requests in ${label} are slow: p95 ${latency(health.p95Ms ?? 0)}`,
          });
      }
    }
    if (env.errors.length === 1)
      found.push({ env: env.name, state: "watch", text: tx`${label} could not be read in full: ${env.errors[0]!}` });
    else if (env.errors.length > 1)
      found.push({
        env: env.name,
        state: "watch",
        text: tx`${label} could not be read in full: ${env.errors[0]!} (and ${env.errors.length - 1} more)`,
      });
  }
  const rank = (s: AzState) => (s === "failing" ? 0 : s === "waits" ? 1 : 2);
  return found.sort((a, b) => rank(a.state) - rank(b.state));
}

/** A revision's own part of its name: `ca-orders-np-api--r0f3a2` → `r0f3a2`. */
export const shortRevision = (name: string): string => {
  const at = name.lastIndexOf("--");
  return at >= 0 && at < name.length - 2 ? name.slice(at + 2) : name;
};

/** How an app's traffic is split over its active revisions, the largest share first: "r0f3a2 80% · r8c1d4 20%". */
export function trafficSplit(app: AzAppSummary): string | null {
  const active = app.revisions.filter((r) => r.active).sort((a, b) => b.trafficWeight - a.trafficWeight);
  if (active.length < 2) return null;
  return active.map((r) => `${shortRevision(r.name)} ${r.trafficWeight}%`).join(" · ");
}

/** When the newest active revision of any app of `env` was made, in ms; `null` without one. */
export function lastDeploy(env: Pick<AzEnvOverview, "apps">): number | null {
  let newest: number | null = null;
  for (const app of env.apps)
    for (const r of app.revisions) {
      const at = r.active ? Date.parse(r.createdTime) : Number.NaN;
      if (!Number.isNaN(at) && (newest === null || at > newest)) newest = at;
    }
  return newest;
}

/**
 * A revision's or replica's name without its app's, which every one of them repeats:
 * `ca-api--0000100` is `--0000100`. Shown with the whole name as its tooltip.
 */
export function ownPart(name: string): string {
  const at = name.indexOf("--");
  return at > 0 ? name.slice(at) : name;
}
