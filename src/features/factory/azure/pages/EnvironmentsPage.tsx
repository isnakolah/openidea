/**
 * The promotion path: one column per environment in the order changes reach them, with the gates
 * between them where approvals wait, and a live feed of what changes.
 */
import clsx from "clsx";
import { Fragment, useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AdoApproval, AzEnvOverview, AzResource } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Icon, SegmentedControl, Toggle, tooltipAttrs } from "@/ui";
import { clock, clockOrDay, duration, useNow } from "../../shared/format";
import { azure, readError } from "../api";
import { envToCompare } from "../local/diff";
import { askFirst } from "../parts/Confirm";
import { EnvChip, envTone, type EnvTone } from "../parts/EnvSwitch";
import { InLink, opensText } from "../parts/InLink";
import { Kpi } from "../parts/Kpi";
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
import { approve } from "../plans";
import { envLabel, go, refreshWaits, tabTitle, useAzure, waitingApprovals, type AzureRoute } from "../store";
import { count, latency, percent, rate, timeOf } from "./numbers";
import { ReadingNow, ReadState } from "./ReadState";
import { KIND_ORDER, kindLabel, routeOfResource } from "./resourceRoutes";
import { roleOf } from "../local/diff";
import { lastDeploy, replicasOf, servingRevision, trafficSplit } from "./summaries";
import { useAzureRead } from "./useAzureRead";
import { activityKind, activityState, approvalsByGate, mergeActivity, type ActivityKind } from "./waiting";
import sections from "./sections.module.css";
import styles from "./EnvironmentsPage.module.css";

/** How long after a command ran in the terminal the approvals are read again. */
const READ_AGAIN_MS = 15_000;

export function EnvironmentsPage() {
  const tx = useTx();
  const overview = useAzure((s) => s.overview.value);
  const approvals = useAzure((s) => s.approvals);
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  const [fold, setFold] = useState(true);
  if (!overview)
    return (
      <section className={styles.page} aria-label={tabTitle("environments")}>
        <ReadingNow text={tx("Reading Azure…")} />
      </section>
    );
  const envs = overview.environments;
  const pending = waitingApprovals(approvals.value);
  const { gates, other } = approvalsByGate(pending, envs);
  return (
    <section className={styles.page} aria-label={tabTitle("environments")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{tx("Where every change is, right now")}</h1>
          <span className={sections.sub}>{pathSummary(envs, pending.length)}</span>
        </div>
        <Toggle checked={fold} onChange={setFold} label={tx("Fold what is healthy")} />
        {envToCompare(envs) !== null && (
          <Button
            size="small"
            icon="diff"
            data-tooltip-focus=""
            {...tooltipAttrs(
              tx("What runs on your machine beside an environment, and a request replayed here"),
              undefined,
              true,
            )}
            onClick={() => go({ page: "local", env: envToCompare(envs)! })}
          >
            Compare with My Machine
          </Button>
        )}
      </header>
      <section className={styles.path} aria-label={tx("Environments, in the order changes reach them")}>
        {envs.map((env, i) => (
          <Fragment key={env.name}>
            {i > 0 && (
              <Gate
                to={env}
                approvals={devops && approvals.value !== null ? (gates[i - 1] ?? []) : null}
                canReview={!!devops}
              />
            )}
            <EnvColumn env={env} tone={envTone(i, env.prod)} fold={fold} />
          </Fragment>
        ))}
      </section>
      {other.length > 0 && (
        <section className={sections.panel} aria-label={tx("Other approvals")}>
          <div className={sections.panelHead}>
            <h2 className={sections.panelTitle}>{tx("Other approvals")}</h2>
            <span className={sections.panelSub}>{tx("Their stage names no environment of the settings")}</span>
          </div>
          <div className={styles.otherApprovals}>
            {other.map((a) => (
              <GateItem key={a.id} approval={a} prod={false} canReview={!!devops} />
            ))}
          </div>
        </section>
      )}
      {!devops && (
        <p className={sections.foot}>{tx("Approvals are not read: the workflow names no Azure DevOps project.")}</p>
      )}
      {approvals.error && <p className={sections.stale}>{tx`Approvals could not be read: ${approvals.error}`}</p>}
      <Feed envs={envs} />
    </section>
  );
}

/** "Nonprod fails · 2 approvals wait at the gates". */
function pathSummary(envs: readonly AzEnvOverview[], waits: number): string {
  const said: string[] = [];
  const failing = envs.filter((e) => envState(e) === "failing");
  if (failing.length === 1) said.push(txNow`${envLabel(failing[0]!)} fails`);
  else if (failing.length > 1) said.push(txNow`${failing.length} environments fail`);
  if (waits === 1) said.push(txNow("One approval waits at a gate"));
  else if (waits > 1) said.push(txNow`${waits} approvals wait at the gates`);
  return said.length ? said.join(" · ") : txNow("Every environment is healthy, and nothing waits at a gate.");
}

/** Between two environments: what waits before changes reach the next one. `null`: not read. */
function Gate({
  to,
  approvals,
  canReview,
}: {
  to: AzEnvOverview;
  approvals: readonly AdoApproval[] | null;
  canReview: boolean;
}) {
  const tx = useTx();
  const name = tx`On to ${envLabel(to)}`;
  return (
    <div className={styles.gate} role="group" aria-label={name}>
      <span className={styles.arrow} aria-hidden="true">
        <i />
        <Icon name="chevron-right" size={12} />
      </span>
      <span className={styles.gateName}>{name}</span>
      {approvals === null ? null : approvals.length ? (
        approvals.map((a) => <GateItem key={a.id} approval={a} prod={to.prod} canReview={canReview} />)
      ) : (
        <div className={styles.gateItem}>
          <span className={styles.gateTitle}>
            <Mark state="healthy" iconOnly tip={null} />
            {tx("Nothing waits")}
          </span>
        </div>
      )}
    </div>
  );
}

/** One approval: what waits, since when, and Review…, which asks before it approves. */
function GateItem({ approval: a, prod, canReview }: { approval: AdoApproval; prod: boolean; canReview: boolean }) {
  const tx = useTx();
  const now = useNow(30_000);
  const since = timeOf(a.createdOn);
  const meta = [a.stageName, since !== null ? tx`waits ${duration(now - since)}` : null].filter(Boolean).join(" · ");
  const review = async () => {
    const project = useProjectWorkflow.getState().workflow?.azureDevops;
    if (!project) return;
    const ran = await askFirst(approve(project, a), { prod });
    if (ran) setTimeout(() => void refreshWaits(), READ_AGAIN_MS);
  };
  return (
    <div className={clsx(styles.gateItem, styles.gateWaits)}>
      <span className={styles.gateTitle}>
        <Mark state="waits" iconOnly />
        <span className={styles.gateTitleText}>{a.pipelineName ?? a.id}</span>
      </span>
      {meta && <span className={styles.gateMeta}>{meta}</span>}
      {a.instructions && <span className={styles.gateMeta}>{a.instructions}</span>}
      {a.minRequiredApprovers > 1 && (
        <span className={styles.gateMeta}>{tx`${a.minRequiredApprovers} approvers needed`}</span>
      )}
      <Button
        size="small"
        className={styles.gateButton}
        disabled={!canReview}
        onClick={() => void review()}
        data-tooltip-focus=""
        {...tooltipAttrs(
          tx("Shows the approval and its command first; it approves only when you say so"),
          undefined,
          true,
        )}
      >
        Review…
      </Button>
    </div>
  );
}

/** Resources of one kind shown as rows; more fold into one line. */
const KIND_ROWS = 3;

/** `resources` by kind, in the order they come. */
function byKind(resources: readonly AzResource[]): [AzResource["kind"], AzResource[]][] {
  const out = new Map<AzResource["kind"], AzResource[]>();
  for (const r of resources) out.set(r.kind, [...(out.get(r.kind) ?? []), r]);
  return [...out];
}

/** One environment: its state, its signals, its apps, and its data and platform resources. */
function EnvColumn({ env, tone, fold }: { env: AzEnvOverview; tone: EnvTone; fold: boolean }) {
  const tx = useTx();
  const [opened, setOpened] = useState(false);
  const [openKinds, setOpenKinds] = useState<ReadonlySet<string>>(new Set());
  const label = envLabel(env);
  const state = envState(env);
  const failing = state === "failing";
  const deployed = lastDeploy(env);
  const others = env.resources
    .filter((r) => r.kind !== "containerApp")
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));
  // Nothing tells a resource's own health yet: they fold while the environment is healthy.
  const folded = fold && !opened && state !== "failing" && state !== "watch" && others.length > 0;
  return (
    <article className={clsx(styles.env, failing && styles.envFailing)} aria-label={label}>
      <header className={styles.envHead}>
        <span className={styles.envTitle}>
          <EnvChip label={label} tone={tone} />
          <Mark state={state} label={env.apps.length ? countsLine(env.apps.map(appState)) : undefined} tip={null} />
        </span>
        {deployed !== null && <span className={styles.envLine}>{tx`Last deploy ${clockOrDay(deployed)}`}</span>}
        <span className={styles.envLine} title={env.resourceGroups.join("\n")}>
          {env.resourceGroups.length === 1 ? tx("1 resource group") : tx`${env.resourceGroups.length} resource groups`}
        </span>
      </header>
      <Signals env={env} />
      {env.errors.map((error) => (
        <p key={error} className={styles.envError}>
          <Icon name="warning" size={12} />
          <span>{error}</span>
        </p>
      ))}
      <div className={styles.envSection}>
        <span className={styles.sectionHead}>{tx("Apps")}</span>
        {env.apps.length ? (
          <div className={sections.rows}>
            {env.apps.map((app) => {
              const route: AzureRoute = { page: "app", env: env.name, name: app.name };
              const split = trafficSplit(app);
              const replicas = replicasOf(app);
              const serving = app.revisions.find((r) => r.name === servingRevision(app));
              const since = timeOf(serving?.createdTime);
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
                    <span className={styles.appLine}>
                      <span className={sections.rowTitle}>{roleOf(app.name)}</span>
                      <span className={clsx(styles.revision, sections.mono)}>
                        {servingRevision(app).replace(app.name, "")}
                      </span>
                    </span>
                    <span className={sections.rowDetail}>
                      {split ?? (since !== null ? tx`Since ${clockOrDay(since)}` : app.runningStatus)}
                    </span>
                  </span>
                  <span className={sections.rowEnd}>{replicas === 1 ? tx("1 replica") : tx`${replicas} replicas`}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className={sections.empty}>{tx("No apps")}</p>
        )}
      </div>
      {others.length > 0 && (
        <div className={clsx(styles.envSection, styles.platform)}>
          <span className={styles.sectionHead}>{tx("Data and platform")}</span>
          {folded ? (
            <button type="button" className={styles.folded} onClick={() => setOpened(true)}>
              <Mark state="healthy" iconOnly tip={null} />
              <span>
                {tx`${others.length} resources: ${[...new Set(others.map((r) => kindLabel(r.kind)))].join(", ")}`}
              </span>
            </button>
          ) : (
            <ul className={styles.platformList}>
              {byKind(others).map(([kind, list]) => {
                // A kind with many resources (or the plumbing Azure adds) shows as one line until opened.
                if ((list.length > KIND_ROWS || kind === "other") && !openKinds.has(kind)) {
                  return (
                    <li key={kind} className={styles.platformRow}>
                      <span className={styles.platformKind}>{kindLabel(kind)}</span>
                      <button
                        type="button"
                        className={styles.platformMore}
                        onClick={() => setOpenKinds((open) => new Set(open).add(kind))}
                      >
                        {tx`${list.length} resources`}
                      </button>
                    </li>
                  );
                }
                return list.map((r) => {
                  const to = routeOfResource(env.name, r);
                  return (
                    <li key={r.id} className={styles.platformRow}>
                      <span className={styles.platformKind}>{kindLabel(r.kind)}</span>
                      {to ? (
                        <InLink to={to} className={styles.platformName}>
                          {r.name}
                        </InLink>
                      ) : (
                        <span className={styles.platformName} title={r.name}>
                          {r.name}
                        </span>
                      )}
                    </li>
                  );
                });
              })}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}

/** Requests, errors and p95 of the last half hour, a line each. */
function Signals({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const health = env.health;
  if (!health) return <p className={clsx(sections.empty, styles.noHealth)}>{tx("No request health")}</p>;
  const points = health.perMinute;
  const at = (i: number) => {
    const t = timeOf(points[i]?.t);
    return t === null ? "" : clock(t);
  };
  const share = health.requests > 0 ? health.failed / health.requests : 0;
  const shareState: AzState = share >= FAILING_SHARE ? "failing" : share >= WATCH_SHARE ? "watch" : "healthy";
  const shares = points.map((p) => (p.requests > 0 ? p.failed / p.requests : null));
  const p95s = points.map((p) => (p.requests > 0 ? p.p95Ms : null));
  const asked = health.requests > 0;
  return (
    <div className={styles.kpis}>
      <Kpi
        label={tx("Requests")}
        value={rate(health.requests / Math.max(1, health.windowMinutes))}
        detail={tx`${count(health.requests)} in ${health.windowMinutes} min`}
        points={points.map((p) => p.requests)}
        zero
        pointText={(i) => tx`${at(i)} · ${rate(points[i]?.requests ?? 0)}`}
      />
      <Kpi
        label={tx("Errors (5xx)")}
        value={percent(share)}
        state={asked && shareState !== "healthy" ? shareState : undefined}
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
        value={asked ? latency(health.p95Ms ?? 0) : "–"}
        state={asked && (health.p95Ms ?? 0) >= SLOW_P95_MS ? "watch" : undefined}
        detail={tx`Last ${health.windowMinutes} min`}
        points={p95s}
        pointText={(i) => {
          const p = p95s[i];
          return p === null || p === undefined ? tx`${at(i)} · no requests` : tx`${at(i)} · ${latency(p)}`;
        }}
      />
    </div>
  );
}

type FeedKind = ActivityKind | "alert";

interface FeedEntry {
  key: string;
  at: string;
  kind: FeedKind;
  state: AzState | null;
  what: string;
  who: string | null;
  env: string;
}

const FEED_HOURS = 2;
/** Events shown at first; more come in steps. */
const FEED_ROWS = 14;

const KIND_WORDS: Readonly<Record<FeedKind, string>> = {
  deploy: "Deploy",
  config: "Config",
  data: "Data",
  access: "Access",
  alert: "Alert",
  other: "Change",
};

type Filter = "all" | Exclude<FeedKind, "other">;

/** What changes in every environment, newest first: the activity log and the alerts. */
function Feed({ envs }: { envs: readonly AzEnvOverview[] }) {
  const tx = useTx();
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(FEED_ROWS);
  const names = envs.map((e) => e.name);
  const fired = useAzure((s) => s.alerts.value?.fired ?? null);
  const now = useNow(60_000);
  const feed = useAzureRead(
    `feed ${names.join(" ")}`,
    async () => {
      const read = await Promise.allSettled(names.map((name) => azure.activity(name, FEED_HOURS)));
      const errors = read.flatMap((r, i) => (r.status === "rejected" ? [`${names[i]}: ${readError(r.reason)}`] : []));
      if (errors.length === read.length && read.length > 0) throw new Error(errors.join(" · "));
      const entries = read.flatMap((r, i) =>
        r.status === "fulfilled" ? r.value.map((a) => ({ ...a, env: names[i]! })) : [],
      );
      return { entries, errors };
    },
    60_000,
  );
  const label = (name: string) => {
    const env = envs.find((e) => e.name === name);
    return env ? envLabel(env) : name;
  };
  const since = now - FEED_HOURS * 3_600_000;
  const alerts: FeedEntry[] = (fired ?? [])
    .filter((a) => (timeOf(a.startedAt) ?? 0) >= since)
    .map((a) => ({
      key: `alert ${a.id}`,
      at: a.startedAt,
      kind: "alert",
      state: a.condition.toLowerCase() === "fired" ? "failing" : "healthy",
      what: a.condition.toLowerCase() === "fired" ? tx`${a.name} fired` : tx`${a.name} stopped firing`,
      who: a.target ? (a.target.split("/").at(-1) ?? a.target) : null,
      env: a.environment ?? "",
    }));
  const options: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "deploy", label: "Deploys" },
    { value: "alert", label: "Alerts" },
    { value: "config", label: "Config" },
    { value: "data", label: "Data" },
    { value: "access", label: "Access" },
  ];
  return (
    <section className={sections.panel} aria-label={tx("What is happening now")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Now")}</h2>
        <span className={sections.panelSub}>{tx`every environment, the last ${FEED_HOURS} hours`}</span>
        <span className={sections.panelEnd}>
          <SegmentedControl
            aria-label="Kinds of events"
            value={filter}
            options={options}
            onChange={(next) => {
              setFilter(next);
              setLimit(FEED_ROWS);
            }}
          />
        </span>
      </div>
      <ReadState reading={feed} retry={feed.retry}>
        {({ entries, errors }) => {
          const changes: FeedEntry[] = entries.map((a, i) => ({
            key: `${a.env} ${a.at} ${a.operation} ${i}`,
            at: a.at,
            kind: activityKind(a),
            state: activityState(a),
            what: a.resource ? `${a.operation} · ${a.resource}` : a.operation,
            who: a.caller || null,
            env: a.env,
          }));
          const matching = mergeActivity([changes, alerts], 400).filter((e) => filter === "all" || e.kind === filter);
          const shown = matching.slice(0, limit);
          const more = Math.min(FEED_ROWS * 2, matching.length - shown.length);
          return (
            <>
              {shown.length ? (
                <ul className={styles.feed} aria-label={tx("Events, newest first")}>
                  {shown.map((e) => {
                    const at = timeOf(e.at);
                    return (
                      <li key={e.key} className={styles.event}>
                        <time className={styles.eventTime} dateTime={e.at}>
                          {at === null ? "" : clockOrDay(at)}
                        </time>
                        <span className={styles.eventKind}>
                          {e.state && <Mark state={e.state} iconOnly />}
                          <em>{tx(KIND_WORDS[e.kind])}</em>
                        </span>
                        <span className={styles.eventText}>
                          {e.what}
                          {e.who && <span className={styles.eventWho}> · {e.who}</span>}
                        </span>
                        <span className={styles.eventEnv}>{e.env ? label(e.env) : ""}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={sections.empty}>{tx`Nothing for this in the last ${FEED_HOURS} hours.`}</p>
              )}
              {more > 0 && (
                <button type="button" className={styles.platformMore} onClick={() => setLimit((n) => n + more)}>
                  {tx`Show ${more} more`}
                </button>
              )}
              {errors.map((error) => (
                <p key={error} className={sections.stale}>
                  {error}
                </p>
              ))}
            </>
          );
        }}
      </ReadState>
      <p className={sections.foot}>{tx("From the Activity log and the alerts, read every minute.")}</p>
    </section>
  );
}
