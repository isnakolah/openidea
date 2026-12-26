/**
 * The whole system at a glance: the environments with their apps and resources and the signals of
 * the one picked, then what waits for the person, what is wrong, what failed and what changed.
 */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { AzActivity, AzEnvOverview, AzFailure, AzureConfig } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { clock, clockOrDay, useNow } from "../../shared/format";
import { azure } from "../api";
import { EnvChip, EnvSwitch, envChoice, envTone, type EnvTone } from "../parts/EnvSwitch";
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
import { count, latency, percent, rate, timeOf } from "./numbers";
import { ReadingNow, ReadState } from "./ReadState";
import { findResource, KIND_ORDER, kindLabel, routeOfResource } from "./resourceRoutes";
import { envHeadline, envSubline, problemsOf, replicasOf, servingRevision } from "./summaries";
import { useAzureRead } from "./useAzureRead";
import { activityState, waitsOf } from "./waiting";
import sections from "./sections.module.css";
import styles from "./SystemPage.module.css";

/** An environment's name as the person reads it, by the config. */
const labelIn = (config: AzureConfig | null | undefined) => (name: string) => {
  const env = config?.environments.find((e) => e.name === name);
  return env ? envLabel(env) : name;
};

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
          <span className={clsx(sections.sub, failing && sections.subDanger)}>{envSubline(env)}</span>
        </div>
        <EnvSwitch envs={envs.map(envChoice)} value={env.name} onChange={pickEnv} />
      </header>
      <div className={styles.layout}>
        <div className={styles.main}>
          <HealthTiles env={env} />
          <EnvGrid envs={envs} picked={env.name} />
        </div>
        <div className={styles.side}>
          <Waiting />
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
        value={health.requests > 0 ? latency(health.p95Ms) : "–"}
        state={health.requests > 0 && health.p95Ms >= SLOW_P95_MS ? "watch" : undefined}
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

/** Every environment side by side: its apps, then its other resources by kind. */
function EnvGrid({ envs, picked }: { envs: readonly AzEnvOverview[]; picked: string }) {
  const tx = useTx();
  return (
    <section className={styles.grid} aria-label={tx("Resources by environment")}>
      {envs.map((env, i) => (
        <EnvColumn key={env.name} env={env} tone={envTone(i, env.prod)} picked={env.name === picked} />
      ))}
    </section>
  );
}

function EnvColumn({ env, tone, picked }: { env: AzEnvOverview; tone: EnvTone; picked: boolean }) {
  const tx = useTx();
  const label = envLabel(env);
  const state = envState(env);
  const others = env.resources.filter((r) => r.kind !== "containerApp");
  const kinds = KIND_ORDER.filter((k) => others.some((r) => r.kind === k));
  return (
    <article className={clsx(styles.envCol, picked && styles.envPicked)} aria-label={label}>
      <header className={styles.envHead}>
        <EnvChip label={label} tone={tone} />
        <Mark state={state} iconOnly />
        <span className={styles.envCounts}>{env.apps.length ? countsLine(env.apps.map(appState)) : tx("No apps")}</span>
      </header>
      {env.errors.map((error) => (
        <p key={error} className={styles.envError}>
          <Icon name="warning" size={12} />
          <span>{error}</span>
        </p>
      ))}
      {env.apps.length > 0 && (
        <div className={sections.rows}>
          {env.apps.map((app) => {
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
        </div>
      )}
      {kinds.length > 0 && (
        <dl className={styles.kinds}>
          {kinds.map((kind) => (
            <div key={kind} className={styles.kind}>
              <dt>{kindLabel(kind)}</dt>
              {others
                .filter((r) => r.kind === kind)
                .map((r) => {
                  const to = routeOfResource(env.name, r);
                  return (
                    <dd key={r.id}>
                      {to ? <InLink to={to}>{r.name}</InLink> : <span className={styles.plainName}>{r.name}</span>}
                    </dd>
                  );
                })}
            </div>
          ))}
        </dl>
      )}
      {!env.apps.length && !others.length && !env.errors.length && (
        <p className={sections.empty}>{tx("Nothing was found in its resource groups.")}</p>
      )}
    </article>
  );
}

/** Alerts that fire, approvals nobody gave, and roles about to end: what hurts first comes first. */
function Waiting() {
  const tx = useTx();
  const now = useNow(30_000);
  const config = useAzure((s) => s.config);
  const alerts = useAzure((s) => s.alerts);
  const approvals = useAzure((s) => s.approvals);
  const pim = useAzure((s) => s.pim);
  const waits = waitsOf({
    firing: firing(alerts.value),
    approvals: waitingApprovals(approvals.value),
    roles: pim.value?.active ?? [],
    label: labelIn(config),
    now,
  });
  const unreadYet = alerts.value === null && pim.value === null && (alerts.busy || pim.busy);
  const problems = [
    alerts.error && tx`Alerts could not be read: ${alerts.error}`,
    approvals.error && tx`Approvals could not be read: ${approvals.error}`,
    pim.error && tx`Access could not be read: ${pim.error}`,
  ].filter((p): p is string => !!p);
  return (
    <section className={sections.panel} aria-label={tx("Waiting for you")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>
          {waits.length ? tx`Waiting for you · ${waits.length}` : tx("Waiting for you")}
        </h2>
        <span className={sections.panelSub}>{tx("what hurts first comes first")}</span>
      </div>
      {unreadYet ? (
        <ReadingNow />
      ) : waits.length ? (
        <div className={sections.rows}>
          {waits.map((w) => (
            <button
              key={w.key}
              type="button"
              className={sections.row}
              onClick={() => go(w.route)}
              data-tooltip-focus=""
              {...tooltipAttrs(opensText(w.route), undefined, true)}
            >
              <Mark state={w.state} iconOnly className={sections.rowMark} />
              <span className={sections.rowText}>
                <span className={sections.rowTitle}>{w.title}</span>
                <span className={sections.rowDetail}>{w.detail}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className={sections.empty}>{tx("Nothing waits for you.")}</p>
      )}
      {problems.map((p) => (
        <p key={p} className={sections.stale}>
          {p}
        </p>
      ))}
    </section>
  );
}

/** What is wrong across the environments, said once, with a way to take it to the Lead. */
function WhatIsWrong({ envs }: { envs: readonly AzEnvOverview[] }) {
  const tx = useTx();
  const at = useAzure((s) => s.overview.at);
  const fires = useAzure((s) => firing(s.alerts.value).length);
  const waits = useAzure((s) => waitingApprovals(s.approvals.value).length);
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
      quote={{ label: tx("Azure · System"), text: lines.length ? lines.map((l) => `· ${l}`).join("\n") : calm }}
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
