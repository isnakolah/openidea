/**
 * What a ticket's merged change did, in order: the merge, the runs it started, the revision of each
 * app that took it in each environment, and the App Configuration keys changed there since. Which
 * apps it touched comes from the same: the revisions its stages made, or the pipelines' names. Pure.
 */
import { tx } from "@/platform/i18n";
import type { AzAppSummary, AzEnvOverview, AzRevision } from "@/platform/ipc";
import { clockOrDay } from "../../shared/format";
import type { Delivery, EnvDelivery } from "../delivery";
import type { AzState } from "../parts/Mark";
import { msOf } from "../timeline";
import { revisionShort } from "./rewind";

const MINUTE = 60_000;
/** A revision made this long after its stage ended still came from it (activation is slow). */
const LATE_MS = 15 * MINUTE;
/** The most config changes said per environment; the rest are counted. */
export const CONFIG_ROWS = 12;

/** A key changed in App Configuration, as the band reads it: never a secret value. */
export interface ConfigChangeLike {
  key: string;
  label: string | null;
  at: string;
  value: string | null;
  masked: boolean;
  keyVaultRef: string | null;
}

export type ChangeKind = "code" | "pipeline" | "deploy" | "config";

export interface ChangeRow {
  key: string;
  /** In ms; `null` when it has no time of its own. */
  at: number | null;
  kind: ChangeKind;
  title: string;
  detail: string;
  state: AzState | null;
  env: string | null;
  /** The run it opens in Pipelines. */
  run: number | null;
  /** The app page it opens. */
  app: string | null;
}

/** The revision of `app` the stage made: created while it ran, or soon after. */
export function revisionOfStage(app: AzAppSummary, env: EnvDelivery): AzRevision | null {
  const start = msOf(env.stage?.startedAt ?? null);
  if (start === null) return null;
  const end = msOf(env.stage?.finishedAt ?? null) ?? Date.now();
  const made = app.revisions
    .map((r) => ({ r, at: msOf(r.createdTime) }))
    .filter((x): x is { r: AzRevision; at: number } => x.at !== null && x.at >= start - MINUTE && x.at <= end + LATE_MS)
    .sort((a, b) => b.at - a.at);
  return made[0]?.r ?? null;
}

const lower = (s: string) => s.toLowerCase();

/** The apps the change touched in `env`: those with a revision its stage made, else those its pipelines name. */
export function touchedApps(delivery: Delivery, env: AzEnvOverview | undefined): AzAppSummary[] {
  if (!env) return [];
  const stage = delivery.envs.find((e) => e.name === env.name);
  const made = stage ? env.apps.filter((a) => revisionOfStage(a, stage) !== null) : [];
  if (made.length) return made;
  const names = delivery.runs.map((r) => lower(r.run.definitionName));
  return env.apps.filter((a) => {
    const role = lower(a.role || a.name);
    return names.some((n) => n.split(/[^a-z0-9]+/).includes(role));
  });
}

/** What a config value shows as: hidden when it looks secret, a Key Vault reference by name only. */
export function configValueText(change: Pick<ConfigChangeLike, "value" | "masked" | "keyVaultRef">): string {
  if (change.keyVaultRef) return tx("Key Vault reference");
  if (change.masked) return tx("hidden");
  if (change.value === null) return tx("deleted");
  return change.value === "" ? tx("empty") : change.value;
}

export interface ChangedInput {
  pr: number;
  title: string;
  mergedAt: number | null;
  mergeCommit: string | null;
  delivery: Delivery;
  envs: readonly AzEnvOverview[];
  /** By environment: keys changed since the merge, newest first. */
  config: Readonly<Record<string, readonly ConfigChangeLike[]>>;
  label: (env: string) => string;
}

export function changedRows(input: ChangedInput): ChangeRow[] {
  const { pr, delivery, label } = input;
  const rows: ChangeRow[] = [];
  const commit = input.mergeCommit ? input.mergeCommit.slice(0, 7) : null;
  rows.push({
    key: "code",
    at: input.mergedAt,
    kind: "code",
    title: commit ? tx`Pull request ${pr} merged into main @ ${commit}` : tx`Pull request ${pr} merged into main`,
    detail: input.title,
    state: "healthy",
    env: null,
    run: null,
    app: null,
  });
  for (const { run, stages } of delivery.runs.slice(0, 6)) {
    const said = stages
      .filter((s) => s.env)
      .map((s) => {
        const at = msOf(s.at);
        const where = label(s.env!);
        return at === null ? where : `${where} ${clockOrDay(at)}`;
      });
    const name = run.definitionName;
    const id = run.id;
    rows.push({
      key: `run ${run.id}`,
      at: msOf(run.queuedAt),
      kind: "pipeline",
      title: tx`${name} · run #${id}`,
      detail: said.length ? said.join(" · ") : tx("No stage deploys to an environment"),
      state: null,
      env: null,
      run: run.id,
      app: null,
    });
  }
  for (const env of delivery.envs) {
    if (env.state === "notYet" || !env.stage) continue;
    const live = input.envs.find((e) => e.name === env.name);
    const where = label(env.name);
    for (const app of live?.apps ?? []) {
      const revision = revisionOfStage(app, env);
      if (!revision) continue;
      const role = app.role || app.name;
      const short = revisionShort(revision.name);
      const serving = app.revisions.find((r) => r.trafficWeight > 0 && r.name !== revision.name);
      const weight = revision.trafficWeight;
      rows.push({
        key: `deploy ${env.name} ${app.name}`,
        at: msOf(revision.createdTime),
        kind: "deploy",
        title:
          weight > 0 ? tx`${role} ${short} takes ${weight}% of ${where}` : tx`${role} ${short} is in ${where} at 0%`,
        detail: serving
          ? tx`${revisionShort(serving.name)} has ${serving.trafficWeight}%`
          : weight >= 100
            ? tx("All traffic")
            : "",
        state: env.state,
        env: env.name,
        run: env.run?.id ?? null,
        app: app.name,
      });
    }
    const changes = input.config[env.name] ?? [];
    for (const c of changes.slice(0, CONFIG_ROWS)) {
      const key = c.label ? `${c.key} (${c.label})` : c.key;
      rows.push({
        key: `config ${env.name} ${c.key} ${c.label ?? ""} ${c.at}`,
        at: msOf(c.at),
        kind: "config",
        title: tx`${key} changed in ${where}`,
        detail: configValueText(c),
        state: null,
        env: env.name,
        run: null,
        app: null,
      });
    }
    const rest = changes.length - CONFIG_ROWS;
    if (rest > 0)
      rows.push({
        key: `config ${env.name} more`,
        at: null,
        kind: "config",
        title: tx`${rest} more keys changed in ${where}`,
        detail: tx("Open Config to see them all"),
        state: null,
        env: env.name,
        run: null,
        app: null,
      });
  }
  return rows.sort((a, b) => (a.at ?? Number.POSITIVE_INFINITY) - (b.at ?? Number.POSITIVE_INFINITY));
}
