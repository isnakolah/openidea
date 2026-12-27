/**
 * The whole system at a glance: the signals of the environment picked, its map with the rewind over
 * the last day, its resources and the logs to query; then the person's day, what is wrong, what
 * failed and what changed.
 */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { AdoApproval, AzActivity, AzEnvOverview, AzFailure, AzFiredAlert } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { clock, clockOrDay } from "../../shared/format";
import { azure } from "../api";
import { ShowMore, usePaged } from "../band/ListTools";
import { EnvSwitch, envChoice } from "../parts/EnvSwitch";
import { InLink, opensText } from "../parts/InLink";
import { Kpi } from "../parts/Kpi";
import { LeadNote } from "../parts/LeadNote";
import {
  appState,
  countsLine,
  envState,
  FAILING_SHARE,
  Mark,
  SLOW_P95_MS,
  WATCH_SHARE,
  type AzState,
} from "../parts/Mark";
import {
  envLabel,
  firing,
  go,
  pickEnv,
  tabTitle,
  useAzure,
  useCurrentEnv,
  waitingApprovals,
  type AzureRoute,
} from "../store";
import { QueryPanel } from "../system/QueryPanel";
import { SystemMap } from "../system/SystemMap";
import { YourDay } from "../system/YourDay";
import { count, latency, percent, rate, timeOf } from "./numbers";
import { ReadingNow, ReadState } from "./ReadState";
import { findResource, KIND_ORDER, kindLabel, routeOfResource } from "./resourceRoutes";
import { envHeadline, envSubline, problemsOf, replicasOf, servingRevision } from "./summaries";
import { useAzureRead } from "./useAzureRead";
import { activityState } from "./waiting";
import sections from "./sections.module.css";
import styles from "./SystemPage.module.css";

export function SystemPage() {
  const tx = useTx();
  const overview = useAzure((s) => s.overview.value);
  const picked = useCurrentEnv();
  if (!overview)
    return (
      <section className={styles.page} aria-label={tabTitle("system")}>
        <ReadingNow text={tx("Reading Azure…")} />
      </section>
    );
  const envs = overview.environments;
  const env = envs.find((e) => e.name === picked) ?? envs[0];
  if (!env)
    return (
      <section className={styles.page} aria-label={tabTitle("system")}>
        <p className={sections.empty}>{tx("The settings name no environment yet.")}</p>
      </section>
    );
  const failing = envState(env) === "failing";
  return (
    <section className={styles.page} aria-label={tabTitle("system")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{envHeadline(env)}</h1>
          <span className={clsx(sections.sub, failing && sections.subDanger)} title={env.resourceGroups.join("\n")}>
            {envSubline(env)}
          </span>
        </div>
        <EnvSwitch envs={envs.map(envChoice)} value={env.name} onChange={pickEnv} />
      </header>
      <div className={styles.layout}>
        <div className={styles.main}>
          <HealthTiles env={env} />
          <SystemMap key={env.name} env={env} />
          <EnvResources env={env} />
          <QueryPanel key={env.name} env={env} />
        </div>
        <div className={styles.side}>
          <YourDay />
          <WhatIsWrong envs={envs} />
          <Failures env={env} />
          <Activity env={env} />
        </div>
      </div>
    </section>
  );
}

/** Requests, 5xx share, p95 and replicas of one environment, each with its last half hour. */
function HealthTiles({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const replicas = env.apps.reduce((sum, a) => sum + replicasOf(a), 0);
  const byApp = env.apps.map((a) => `${a.role || a.name} ${replicasOf(a)}`).join(" · ");
  const replicaTile = (
    <Kpi
      label={tx("Replicas")}
      value={count(replicas)}
      detail={byApp || tx("No apps")}
      opens={opensText({ page: "app", env: env.name })}
      onOpen={() => go({ page: "app", env: env.name })}
    />
  );
  const health = env.health;
  if (!health)
    return (
      <section className={styles.tiles} aria-label={tx("Signals")}>
        <p className={clsx(sections.empty, styles.noHealth)}>
          {tx("No request health here: the environment has no Application Insights, or it could not be read.")}
        </p>
        {replicaTile}
      </section>
    );
  const points = health.perMinute;
  const at = (i: number) => {
    const t = timeOf(points[i]?.t);
    return t === null ? "" : clock(t);
  };
  const share = health.requests > 0 ? health.failed / health.requests : 0;
  const shareState: AzState = share >= FAILING_SHARE ? "failing" : share >= WATCH_SHARE ? "watch" : "healthy";
  const shares = points.map((p) => (p.requests > 0 ? p.failed / p.requests : null));
  const p95s = points.map((p) => (p.requests > 0 ? p.p95Ms : null));
  const window = health.windowMinutes;
  return (
    <section className={styles.tiles} aria-label={tx("Signals")}>
      <Kpi
        label={tx("Requests")}
        value={rate(health.requests / Math.max(1, window))}
        detail={tx`${count(health.requests)} in the last ${window} min`}
        points={points.map((p) => p.requests)}
        zero
        pointText={(i) => tx`${at(i)} · ${rate(points[i]?.requests ?? 0)}`}
      />
      <Kpi
        label={tx("5xx share")}
        value={percent(share)}
        state={health.requests > 0 ? shareState : undefined}
        detail={health.failed ? tx`${count(health.failed)} answered 5xx` : tx("None answered 5xx")}
        points={shares}
        zero
        pointText={(i) => {
          const s = shares[i];
          return s === null || s === undefined ? tx`${at(i)} · no requests` : tx`${at(i)} · ${percent(s)}`;
        }}
      />
      <Kpi
        label={tx("p95")}
        value={health.requests > 0 ? latency(health.p95Ms ?? 0) : "–"}
        state={health.requests > 0 && (health.p95Ms ?? 0) >= SLOW_P95_MS ? "watch" : undefined}
        detail={tx`Response time, last ${window} min`}
        points={p95s}
        pointText={(i) => {
          const p = p95s[i];
          return p === null || p === undefined ? tx`${at(i)} · no requests` : tx`${at(i)} · ${latency(p)}`;
        }}
      />
      {replicaTile}
    </section>
  );
}

/** A kind with more resources than this starts folded; so does every kind when there are many. */
const OPEN_KIND = 6;
const OPEN_ALL = 24;
const APP_ROWS = 12;

const STATE_RANK: Readonly<Record<AzState, number>> = {
  failing: 0,
  waits: 1,
  watch: 2,
  deploying: 3,
  notYet: 4,
  healthy: 5,
};

/** The picked environment's apps, then its other resources by kind, folded when there are many. */
function EnvResources({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const label = envLabel(env);
  const others = env.resources.filter((r) => r.kind !== "containerApp");
  const kinds = KIND_ORDER.filter((k) => others.some((r) => r.kind === k));
  const [shown, more] = usePaged(APP_ROWS, env.name);
  // Failing and watched apps first, so they never hide under "Show more".
  const apps = [...env.apps].sort((a, b) => STATE_RANK[appState(a)] - STATE_RANK[appState(b)]);
  return (
    <section className={sections.panel} aria-label={tx`Resources of ${label}`}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Resources")}</h2>
        <span className={sections.panelSub}>
          {env.apps.length ? countsLine(env.apps.map(appState)) : tx("No apps")}
        </span>
      </div>
      {env.errors.map((error) => (
        <p key={error} className={styles.envError}>
          <Icon name="warning" size={12} />
          <span>{error}</span>
        </p>
      ))}
      {apps.length > 0 && (
        <div className={sections.rows}>
          {apps.slice(0, shown).map((app) => {
            const route: AzureRoute = { page: "app", env: env.name, name: app.name };
            const replicas = replicasOf(app);
            return (
              <button
                key={app.id}
                type="button"
                className={sections.row}
                onClick={() => go(route)}
                data-tooltip-focus=""
                {...tooltipAttrs(opensText(route), undefined, true)}
              >
                <Mark state={appState(app)} iconOnly tip={null} className={sections.rowMark} />
                <span className={sections.rowText}>
                  <span className={sections.rowTitle}>{app.name}</span>
                  <span className={clsx(sections.rowDetail, sections.mono)}>{servingRevision(app)}</span>
                </span>
                <span className={sections.rowEnd}>{replicas === 1 ? tx("1 replica") : tx`${replicas} replicas`}</span>
              </button>
            );
          })}
          <ShowMore left={apps.length - shown} step={APP_ROWS} onMore={more} />
        </div>
      )}
      {kinds.length > 0 && (
        <div className={styles.kinds}>
          {kinds.map((kind) => {
            const list = others.filter((r) => r.kind === kind);
            return (
              <details key={kind} className={styles.kind} open={others.length <= OPEN_ALL && list.length <= OPEN_KIND}>
                <summary className={styles.kindHead}>
                  <span>{kindLabel(kind)}</span>
                  <span className={styles.kindCount}>{count(list.length)}</span>
                </summary>
                <ul className={styles.kindList}>
                  {list.map((r) => {
                    const to = routeOfResource(env.name, r);
                    return (
                      <li key={r.id} title={r.name}>
                        {to ? <InLink to={to}>{r.name}</InLink> : <span className={styles.plainName}>{r.name}</span>}
                      </li>
                    );
                  })}
                </ul>
              </details>
            );
          })}
        </div>
      )}
      {!env.apps.length && !others.length && !env.errors.length && (
        <p className={sections.empty}>{tx("Nothing was found in its resource groups.")}</p>
      )}
    </section>
  );
}

/** What is wrong across the environments, said once, with a way to take it to the Lead. */
function WhatIsWrong({ envs }: { envs: readonly AzEnvOverview[] }) {
  const tx = useTx();
  const at = useAzure((s) => s.overview.at);
  const alerts = useAzure((s) => s.alerts.value);
  const approvals = useAzure((s) => s.approvals.value);
  const fired = firing(alerts);
  const waiting = waitingApprovals(approvals);
  const fires = fired.length;
  const waits = waiting.length;
  const problems = problemsOf(envs);
  const lines = problems.map((p) => p.text);
  if (fires === 1) lines.push(tx("One alert fires"));
  else if (fires > 1) lines.push(tx`${fires} alerts fire`);
  if (waits === 1) lines.push(tx("One approval waits for you"));
  else if (waits > 1) lines.push(tx`${waits} approvals wait for you`);
  const app = problems.find((p) => p.app);
  const calm = tx("Nothing is wrong in Azure: every environment is healthy and no alert fires.");
  return (
    <LeadNote
      at={at}
      about={tx("the whole system")}
      quote={{
        label: tx("Azure · System"),
        text: [lines.length ? lines.map((l) => `· ${l}`).join("\n") : calm, readingsOf(envs, fired, waiting, tx)]
          .filter(Boolean)
          .join("\n\n"),
      }}
      actions={
        app?.app ? (
          <Button size="small" onClick={() => go({ page: "app", env: app.env, name: app.app })}>
            {tx`Open ${app.app}`}
          </Button>
        ) : undefined
      }
    >
      {lines.length ? (
        <>
          <p className={styles.leadLine}>{tx("What is wrong now:")}</p>
          <ul className={styles.leadList}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className={styles.leadLine}>{calm}</p>
      )}
    </LeadNote>
  );
}

/** Alerts and approvals named in the Lead's quote; the rest are counted. */
const QUOTE_ROWS = 8;

/** The readings behind the note, for the Lead: each environment's numbers, the alerts, the approvals. */
function readingsOf(
  envs: readonly AzEnvOverview[],
  fired: readonly AzFiredAlert[],
  waiting: readonly AdoApproval[],
  tx: ReturnType<typeof useTx>,
): string {
  const lines = envs.map((env) => {
    const label = envLabel(env);
    const apps = env.apps.length ? countsLine(env.apps.map(appState)) : tx("No apps");
    const h = env.health;
    if (!h) return tx`${label}: ${apps}; no request health`;
    const share = h.requests > 0 ? percent(h.failed / h.requests) : "–";
    const p95 = h.requests > 0 ? latency(h.p95Ms ?? 0) : "–";
    return tx`${label}: ${apps}; ${count(h.requests)} requests in ${h.windowMinutes} min, ${share} 5xx, p95 ${p95}`;
  });
  const alertNames = fired.slice(0, QUOTE_ROWS).map((a) => `${a.name} (${a.severity})`);
  if (fired.length > QUOTE_ROWS) alertNames.push(tx`${fired.length - QUOTE_ROWS} more`);
  if (alertNames.length) lines.push(tx`Alerts firing: ${alertNames.join(", ")}`);
  const stages = waiting
    .slice(0, QUOTE_ROWS)
    .map((a) => [a.pipelineName, a.stageName].filter(Boolean).join(" › ") || a.id);
  if (waiting.length > QUOTE_ROWS) stages.push(tx`${waiting.length - QUOTE_ROWS} more`);
  if (stages.length) lines.push(tx`Approvals waiting: ${stages.join(", ")}`);
  return lines.map((l) => `· ${l}`).join("\n");
}

/** Failed requests of the last hour, grouped; each opens a sample's trace. */
function Failures({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const failures = useAzureRead(`failures ${env.name}`, () => azure.failures(env.name, 60), 60_000);
  const label = envLabel(env);
  return (
    <section className={sections.panel} aria-label={tx("Failures")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Failures")}</h2>
        <span className={sections.panelSub}>{tx`last hour in ${label}`}</span>
      </div>
      <ReadState
        reading={failures}
        retry={failures.retry}
        isEmpty={(list) => list.length === 0}
        empty={tx("No request failed in the last hour.")}
      >
        {(list) => (
          <div className={sections.rows}>
            {list.slice(0, 6).map((f) => (
              <FailureRow key={`${f.operationName} ${f.resultCode} ${f.role}`} env={env.name} failure={f} />
            ))}
          </div>
        )}
      </ReadState>
    </section>
  );
}

function FailureRow({ env, failure: f }: { env: string; failure: AzFailure }) {
  const tx = useTx();
  const last = timeOf(f.lastAt);
  const route: AzureRoute | null = f.sampleOperationId
    ? { page: "trace", env, operationId: f.sampleOperationId }
    : null;
  const detail = [f.resultCode, f.role, last !== null ? tx`last ${clockOrDay(last)}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      className={sections.row}
      disabled={!route}
      onClick={() => route && go(route)}
      data-tooltip-focus=""
      {...tooltipAttrs(route ? opensText(route) : undefined, undefined, true)}
    >
      <Mark state="failing" iconOnly tip={null} className={sections.rowMark} />
      <span className={sections.rowText}>
        <span className={sections.rowTitle}>{f.operationName}</span>
        <span className={sections.rowDetail}>{detail}</span>
        {f.problem && (
          <span className={sections.rowDetail}>
            {f.problemCount > 1 ? tx`${f.problem} · ${count(f.problemCount)} times` : f.problem}
          </span>
        )}
      </span>
      <span className={sections.rowEnd} aria-label={tx`Failed ${count(f.count)} times`}>
        {`${count(f.count)}×`}
      </span>
    </button>
  );
}

/** What changed in the environment lately, from the activity log. */
function Activity({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const activity = useAzureRead(`activity ${env.name} 6`, () => azure.activity(env.name, 6), 120_000);
  const label = envLabel(env);
  return (
    <section className={sections.panel} aria-label={tx("Recent activity")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Recent activity")}</h2>
        <span className={sections.panelSub}>{tx`last 6 h in ${label}`}</span>
        <span className={sections.panelEnd}>
          <InLink to={{ tab: "environments" }}>{tx("All activity")}</InLink>
        </span>
      </div>
      <ReadState
        reading={activity}
        retry={activity.retry}
        isEmpty={(list) => list.length === 0}
        empty={tx("Nothing changed in the last 6 hours.")}
      >
        {(list) => (
          <ul className={styles.activity}>
            {list.slice(0, 8).map((a, i) => (
              <ActivityRow
                // oxlint-disable-next-line react/no-array-index-key -- entries have no id of their own
                key={`${a.at} ${a.operation} ${i}`}
                entry={a}
                env={env.name}
                envs={envs ?? []}
              />
            ))}
          </ul>
        )}
      </ReadState>
    </section>
  );
}

function ActivityRow({ entry: a, env, envs }: { entry: AzActivity; env: string; envs: readonly AzEnvOverview[] }) {
  const at = timeOf(a.at);
  const state = activityState(a);
  const found = a.resource ? findResource(envs, a.resource, env) : null;
  const to = found ? routeOfResource(found.env, found.resource) : null;
  return (
    <li className={styles.activityRow}>
      <time className={styles.activityTime} dateTime={a.at}>
        {at === null ? "" : clockOrDay(at)}
      </time>
      <span className={styles.activityMark}>{state && <Mark state={state} iconOnly />}</span>
      <span className={styles.activityText}>
        <span className={styles.activityWhat}>{a.operation}</span>
        <span className={styles.activityWho}>
          {to ? <InLink to={to}>{a.resource}</InLink> : a.resource}
          {a.caller && <> · {a.caller}</>}
        </span>
      </span>
    </li>
  );
}
