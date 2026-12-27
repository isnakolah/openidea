/**
 * A container app in one environment: its revisions and the traffic each takes, its replicas, how
 * it scales and is reached, the last two hours in numbers, its variables and secrets (names and
 * where they come from, never a value), and the requests it failed lately. Moving traffic and
 * restarting a revision ask first and run `az` in the terminal.
 */
import clsx from "clsx";
import { useState } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { AzAppDetail, AzAppSummary, AzFailure, AzMetricSeries, AzReplica, AzRevision } from "@/platform/ipc";
import { Button, Dialog, IconButton, Input, RadioGroup, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { bytes, clock, clockOrDay, duration, useNow } from "../../shared/format";
import { azure } from "../api";
import { askFirst } from "../parts/Confirm";
import { InLink } from "../parts/InLink";
import { Kpi } from "../parts/Kpi";
import { appState, Mark, revisionState, azStateWord, type AzState } from "../parts/Mark";
import { revisionRestart, trafficSet, type AppTarget, type RevisionWeight } from "../plans";
import { LogStream } from "../resources/LogStream";
import { containerConsole } from "../resources/plans";
import { envOverview, go, useAzure, type ResourceRoute } from "../store";
import { count, latency, timeOf } from "./numbers";
import {
  Card,
  Facts,
  Nothing,
  PageHead,
  Pill,
  ReadState,
  TopRow,
  useEnvLabel,
  useIsProd,
  useRead,
  type Read,
} from "./ResourceFrame";
import {
  armParts,
  lastValue,
  levelState,
  parseImage,
  registryNames,
  sameRole,
  seriesNamed,
  seriesValues,
  sumValues,
} from "./resourceModel";
import { ownPart } from "./summaries";
import styles from "./AppPage.module.css";
import sections from "./sections.module.css";

/** The metrics of the chart row, over two hours in five-minute points. */
const METRICS = ["Requests", "UsageNanoCores", "WorkingSetBytes", "RestartCount"];
const WINDOW_MINUTES = 120;
const POINT_MINUTES = 5;

export function AppPage({ route }: { route: ResourceRoute }) {
  return route.name ? <App env={route.env} name={route.name} /> : <AppList env={route.env} />;
}

/** The apps of an environment, for a route that names none. */
function AppList({ env }: { env: string }) {
  const tx = useTx();
  const overview = useAzure((s) => envOverview(s, env));
  const reading = useAzure((s) => s.overview.value === null && !s.overview.error);
  const label = useEnvLabel(env);
  return (
    <section className={styles.page} aria-label={tx`Container Apps in ${label}`}>
      <TopRow env={env} here={tx("Container Apps")} onEnv={(next) => go({ page: "app", env: next })} />
      <PageHead title={tx("Container Apps")} line={label} />
      <Card title={tx("Apps")}>
        {!overview ? (
          <Nothing>{reading ? tx("Reading Azure…") : tx`${label} was not read.`}</Nothing>
        ) : overview.apps.length === 0 ? (
          <Nothing>{tx`No container apps in ${label}.`}</Nothing>
        ) : (
          <ul className={styles.list}>
            {overview.apps.map((app) => (
              <li key={app.id} className={styles.listRow}>
                <Mark state={appState(app)} iconOnly />
                <InLink to={{ page: "app", env, name: app.name }}>{app.role}</InLink>
                <span className={styles.mono}>{app.name}</span>
                <span className={styles.muted}>{app.latestRevision}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function App({ env, name }: { env: string; name: string }) {
  const tx = useTx();
  const label = useEnvLabel(env);
  const prod = useIsProd(env);
  const overview = useAzure((s) => envOverview(s, env));
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const extra = useAzure((s) => s.config?.registries ?? null);
  const known = overview?.apps.find((a) => a.name === name);
  const detail = useRead(() => azure.app(env, name), `app:${env}:${name}`, true);
  const summary = detail.value?.summary ?? known;
  const id = summary?.id ?? null;
  const metrics = useRead(
    id ? () => azure.metrics(id, METRICS, WINDOW_MINUTES, POINT_MINUTES) : null,
    `metrics:${id}`,
    true,
  );
  const failures = useRead(() => azure.failures(env, WINDOW_MINUTES), `failures:${env}`, true);
  const health = summary ? overview?.health?.byRole.find((r) => sameRole(r.role, summary)) : undefined;

  const toEnv = (next: string) => {
    const twin = envs?.find((e) => e.name === next)?.apps.find((a) => summary && a.role === summary.role);
    go({ page: "app", env: next, name: twin?.name });
  };

  const state: AzState | null = summary ? appState(summary) : null;
  const line = [
    state && azStateWord(state),
    health &&
      tx`${count(health.requests)} requests, ${count(health.failed)} failed in the last hour · p95 ${latency(health.p95Ms ?? 0)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const target: AppTarget | null = summary
    ? {
        app: summary.name,
        resourceGroup: armParts(summary.id).resourceGroup ?? "",
        subscription: armParts(summary.id).subscription,
      }
    : null;
  const active = (detail.value?.revisions ?? summary?.revisions ?? []).filter((r) => r.active);
  const [asking, setAsking] = useState<"traffic" | "restart" | "console" | null>(null);
  const replicas = detail.value?.replicas ?? [];

  // With several replicas, a dialog asks which one; with none read yet, Azure picks.
  const openConsole = (replica?: AzReplica) => {
    if (!target) return;
    const one = replica ?? replicas[0];
    if (!replica && replicas.length > 1) setAsking("console");
    else void askFirst(containerConsole(target, one ? { revision: one.revision, replica: one.name } : {}), { prod });
  };

  const restart = () => {
    if (!target) return;
    if (active.length === 1) void askFirst(revisionRestart(target, active[0]!.name), { prod });
    else setAsking("restart");
  };

  const mine = failures.value && summary ? failures.value.filter((f) => sameRole(f.role, summary)) : null;
  const askLead = () => {
    if (!summary) return;
    askLeadAbout({
      label: tx`${summary.role} in ${label}`,
      text: appBrief(summary, label, detail.value, mine, health),
    });
  };

  return (
    <section className={styles.page} aria-label={tx`${name} in ${label}`}>
      <TopRow env={env} here={summary?.role ?? name} onEnv={toEnv} />
      <PageHead
        state={state}
        title={summary?.role ?? name}
        name={name}
        line={line}
        actions={
          <>
            <Button size="small" disabled={!summary} onClick={askLead}>
              Ask the Lead about this
            </Button>
            <Button size="small" icon="terminal" disabled={!target} onClick={() => openConsole()}>
              Open a Console…
            </Button>
            <Button size="small" disabled={!target || active.length === 0} onClick={restart}>
              Restart Revision…
            </Button>
            {active.length > 1 && (
              <Button size="small" disabled={!target} onClick={() => setAsking("traffic")}>
                Move Traffic…
              </Button>
            )}
          </>
        }
        meta={
          summary && <AppMeta summary={summary} env={env} registries={envs ? registryNames(envs, extra ?? []) : []} />
        }
      />
      {!summary && detail.error && (
        <ReadState read={detail} reading={tx("Reading the app…")}>
          {() => null}
        </ReadState>
      )}
      <div className={styles.columns}>
        <div className={styles.column}>
          <Revisions detail={detail} summary={summary} onTraffic={() => setAsking("traffic")} />
          <Charts read={metrics} />
          <Failures env={env} read={failures} mine={mine} />
        </div>
        <div className={styles.column}>
          <Replicas detail={detail} onConsole={target ? openConsole : undefined} />
          <ScaleAndIngress detail={detail} />
          <Variables env={env} detail={detail} />
        </div>
      </div>
      <LogStream key={`${env}\u0000${name}`} env={env} name={name} target={target} replicas={replicas} prod={prod} />
      {asking === "console" && target && (
        <ConsoleDialog target={target} replicas={replicas} prod={prod} onClose={() => setAsking(null)} />
      )}
      {asking === "traffic" && target && (
        <TrafficDialog target={target} revisions={active} prod={prod} onClose={() => setAsking(null)} />
      )}
      {asking === "restart" && target && (
        <RestartDialog target={target} revisions={active} prod={prod} onClose={() => setAsking(null)} />
      )}
    </section>
  );
}

/** Runs which image, from where, in which resource group. */
function AppMeta({ summary, env, registries }: { summary: AzAppSummary; env: string; registries: readonly string[] }) {
  const tx = useTx();
  const serving = [...summary.revisions].sort((a, b) => b.trafficWeight - a.trafficWeight)[0];
  const image = serving ? parseImage(serving.image) : null;
  const registry = image?.registry ? image.registry.split(".")[0]! : "";
  const listed = registries.find((r) => r.toLowerCase() === registry.toLowerCase());
  const imageText = image ? `${image.repository}${image.tag ? `:${image.tag}` : ""}` : null;
  const group = armParts(summary.id).resourceGroup;
  return (
    <>
      {imageText && (
        <span>
          {tx("Image")}{" "}
          {listed ? (
            <InLink to={{ page: "registry", env, name: listed }}>
              <span className={styles.mono}>{imageText}</span>
            </InLink>
          ) : (
            <span className={styles.mono} {...tooltipAttrs(serving!.image, undefined, true)}>
              {imageText}
            </span>
          )}
        </span>
      )}
      {group && (
        <span>
          {tx("Resource group")} <span className={styles.mono}>{group}</span>
        </span>
      )}
      {summary.fqdn && (
        <span>
          {tx("Host")} <span className={styles.mono}>{summary.fqdn}</span>
        </span>
      )}
    </>
  );
}

function Revisions({
  detail,
  summary,
  onTraffic,
}: {
  detail: Read<AzAppDetail>;
  summary: AzAppSummary | undefined;
  onTraffic: () => void;
}) {
  const tx = useTx();
  const [older, setOlder] = useState(false);
  const all = detail.value?.revisions ?? summary?.revisions ?? null;
  const active = all?.filter((r) => r.active) ?? [];
  const inactive = all?.filter((r) => !r.active) ?? [];
  const serving = active.filter((r) => r.trafficWeight > 0).length;
  const sub =
    active.length === 1
      ? tx("One active revision")
      : tx`${active.length} active revisions · traffic split over ${serving}`;
  return (
    <Card
      title={tx("Revisions and traffic")}
      sub={all ? sub : undefined}
      actions={
        active.length > 1 && (
          <Button size="small" variant="ghost" onClick={onTraffic}>
            Move Traffic…
          </Button>
        )
      }
    >
      {all === null ? (
        <ReadState read={detail} reading={tx("Reading the revisions…")}>
          {() => null}
        </ReadState>
      ) : all.length === 0 ? (
        <Nothing>{tx("No revisions.")}</Nothing>
      ) : (
        <div role="table" aria-label={tx("Revisions")} className={styles.table}>
          <div role="row" className={clsx(styles.rev, styles.headRow)}>
            <span role="columnheader">{tx("Revision")}</span>
            <span role="columnheader">{tx("Traffic")}</span>
            <span role="columnheader">{tx("Image")}</span>
            <span role="columnheader">{tx("Created")}</span>
            <span role="columnheader">{tx("Replicas")}</span>
          </div>
          {[...active, ...(older ? inactive : [])].map((r) => (
            <RevisionRow key={r.name} revision={r} />
          ))}
          {inactive.length > 0 && (
            <div className={styles.folded}>
              <span>
                {inactive.length === 1
                  ? tx("One older revision, inactive")
                  : tx`${inactive.length} older revisions, inactive`}
              </span>
              <Button size="small" variant="ghost" aria-expanded={older} onClick={() => setOlder(!older)}>
                {older ? "Hide" : "Show"}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function RevisionRow({ revision }: { revision: AzRevision }) {
  const tx = useTx();
  const state = revision.active ? revisionState(revision) : "notYet";
  const image = parseImage(revision.image);
  const created = timeOf(revision.createdTime);
  return (
    <div role="row" className={clsx(styles.rev, styles.revRow)}>
      <span role="cell" className={styles.revName}>
        <Mark state={state} iconOnly tip={revision.active ? azStateWord(state) : tx("Inactive")} />
        <span className={clsx(styles.mono, sections.clip)} title={revision.name}>
          {ownPart(revision.name)}
        </span>
      </span>
      <span role="cell" className={styles.traffic} aria-label={tx`${revision.trafficWeight}% of traffic`}>
        <span className={styles.bar} aria-hidden="true">
          <i style={{ width: `${Math.min(100, Math.max(0, revision.trafficWeight))}%` }} />
        </span>
        <span className={styles.num}>{revision.trafficWeight}%</span>
      </span>
      <span role="cell" className={styles.cellMono} {...tooltipAttrs(revision.image, undefined, true)}>
        {image ? `${image.repository.split("/").at(-1)}${image.tag ? `:${image.tag}` : ""}` : revision.image}
      </span>
      <span role="cell" className={styles.cellMono}>
        {created !== null ? clockOrDay(created) : ""}
      </span>
      <span role="cell" className={styles.cellMono}>
        {revision.replicas}
      </span>
    </div>
  );
}

const timeAt = (series: AzMetricSeries | undefined, i: number) => {
  const at = timeOf(series?.points[i]?.t);
  return at === null ? "" : clock(at);
};

const cores = (nano: number) => {
  const value = nano / 1e9;
  return value >= 1 ? value.toFixed(2) : value >= 0.01 ? value.toFixed(2) : value.toFixed(3);
};

function Charts({ read }: { read: Read<AzMetricSeries[]> }) {
  const tx = useTx();
  return (
    <Card title={tx("The last 2 hours")} sub={tx("from Azure Monitor, a point every 5 minutes")}>
      <ReadState read={read} reading={tx("Reading the metrics…")}>
        {(all) => {
          const requests = seriesNamed(all, "Requests");
          const cpu = seriesNamed(all, "UsageNanoCores");
          const memory = seriesNamed(all, "WorkingSetBytes");
          const restarts = seriesNamed(all, "RestartCount");
          const requestValues = seriesValues(requests, "total");
          const cpuValues = seriesValues(cpu, "average");
          const memoryValues = seriesValues(memory, "average");
          const restartValues = seriesValues(restarts, "maximum");
          const cpuNow = lastValue(cpuValues);
          const memoryNow = lastValue(memoryValues);
          const restartSum = sumValues(restartValues);
          if (!requests && !cpu && !memory && !restarts)
            return <Nothing>{tx("Azure Monitor has no metrics for this app yet.")}</Nothing>;
          return (
            <div className={styles.charts}>
              <Kpi
                label={tx("Requests")}
                value={count(sumValues(requestValues))}
                detail={tx("in 2 hours")}
                points={requestValues}
                zero
                pointText={(i) => {
                  const time = timeAt(requests, i);
                  const requestCount = count(requestValues[i] ?? 0);
                  return tx`${time} · ${requestCount} requests`;
                }}
              />
              <Kpi
                label={tx("CPU")}
                value={cpuNow === null ? "–" : tx`${cores(cpuNow)} cores`}
                detail={tx("average, now")}
                points={cpuValues.map((v) => (v === null ? null : v / 1e9))}
                zero
                pointText={(i) => {
                  const time = timeAt(cpu, i);
                  const coreCount = cores(cpuValues[i] ?? 0);
                  return tx`${time} · ${coreCount} cores`;
                }}
              />
              <Kpi
                label={tx("Memory")}
                value={memoryNow === null ? "–" : bytes(memoryNow)}
                detail={tx("working set, now")}
                points={memoryValues}
                pointText={(i) => `${timeAt(memory, i)} · ${bytes(memoryValues[i] ?? 0)}`}
              />
              <Kpi
                label={tx("Restarts")}
                value={count(restartSum)}
                state={levelState(restartSum, 1, 5)}
                detail={tx("in 2 hours")}
                points={restartValues}
                zero
                pointText={(i) => {
                  const time = timeAt(restarts, i);
                  const restartCount = count(restartValues[i] ?? 0);
                  return tx`${time} · ${restartCount} restarts`;
                }}
              />
            </div>
          );
        }}
      </ReadState>
    </Card>
  );
}

function replicaState(replica: AzReplica): AzState {
  const running = replica.runningState.toLowerCase();
  if (running === "failed" || running === "notrunning") return "failing";
  if (running === "starting" || running === "pending" || running === "provisioning") return "deploying";
  if (replica.containers.some((c) => !c.ready)) return "watch";
  return running === "running" || running === "" ? "healthy" : "watch";
}

function Replicas({ detail, onConsole }: { detail: Read<AzAppDetail>; onConsole?: (replica: AzReplica) => void }) {
  const tx = useTx();
  const now = useNow(60_000);
  const value = detail.value;
  const sub = value ? tx`${value.replicas.length} running · min ${value.scale.min}, max ${value.scale.max}` : undefined;
  return (
    <Card title={tx("Replicas")} sub={sub}>
      <ReadState read={detail} reading={tx("Reading the replicas…")}>
        {({ replicas }) =>
          replicas.length === 0 ? (
            <Nothing>{tx("No replica runs now: the app scaled to zero, or it is stopped.")}</Nothing>
          ) : (
            <ul className={styles.list}>
              {replicas.map((r) => {
                const created = timeOf(r.createdTime);
                const restarts = r.containers.reduce((sum, c) => sum + c.restartCount, 0);
                const ready = r.containers.filter((c) => c.ready).length;
                return (
                  <li key={r.name} className={styles.replica}>
                    <Mark state={replicaState(r)} iconOnly tip={r.runningState || azStateWord(replicaState(r))} />
                    <span className={styles.replicaName}>
                      <b className={clsx(styles.mono, sections.clip)} title={r.name}>
                        {ownPart(r.name)}
                      </b>
                      <span className={clsx(styles.muted, sections.clip)} title={r.revision}>
                        {created !== null
                          ? tx`${ownPart(r.revision)} · up ${duration(now - created)}`
                          : ownPart(r.revision)}
                      </span>
                    </span>
                    <span className={styles.replicaNumbers}>
                      <span>{tx`${ready} of ${r.containers.length} ready`}</span>
                      <span>{restarts === 1 ? tx("One restart") : tx`${restarts} restarts`}</span>
                    </span>
                    {onConsole && (
                      <IconButton
                        icon="terminal"
                        size="small"
                        title={tx`Open a console in ${r.name}…`}
                        onClick={() => onConsole(r)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </ReadState>
    </Card>
  );
}

function ScaleAndIngress({ detail }: { detail: Read<AzAppDetail> }) {
  const tx = useTx();
  return (
    <Card title={tx("Scale and ingress")}>
      <ReadState read={detail} reading={tx("Reading the app…")}>
        {({ scale, ingress }) => (
          <Facts
            rows={[
              [tx("Replicas"), tx`min ${scale.min} · max ${scale.max}`],
              [
                tx("Scale rules"),
                scale.rules.length ? (
                  <ul className={styles.plain}>
                    {scale.rules.map((rule) => (
                      <li key={rule.name}>
                        <span className={styles.mono}>{rule.name}</span> · {rule.kind}
                        {rule.metadata.length > 0 && (
                          <span className={styles.muted}>
                            {" "}
                            · {rule.metadata.map((m) => `${m.key} ${m.value}`).join(", ")}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  tx("None: it stays at its minimum")
                ),
              ],
              [
                tx("Ingress"),
                !ingress
                  ? tx("None: nothing reaches it from outside")
                  : ingress.external
                    ? tx`External · port ${ingress.targetPort} · ${ingress.transport}`
                    : tx`Internal only · port ${ingress.targetPort} · ${ingress.transport}`,
              ],
              !!ingress?.fqdn && [tx("Host"), <span className={styles.mono}>{ingress.fqdn}</span>],
            ]}
          />
        )}
      </ReadState>
    </Card>
  );
}

function Variables({ env, detail }: { env: string; detail: Read<AzAppDetail> }) {
  const tx = useTx();
  return (
    <Card
      title={tx("Variables and secrets")}
      sub={tx("names and where each comes from")}
      foot={
        <>
          <span>{tx("Values are never shown, copied or sent to an agent.")}</span>
          <InLink to={{ page: "config", env }}>{tx("Open Config and secrets")}</InLink>
        </>
      }
    >
      <ReadState read={detail} reading={tx("Reading the app…")}>
        {({ env: vars, secrets }) => {
          const containers = new Set(vars.map((v) => v.container));
          if (!vars.length && !secrets.length) return <Nothing>{tx("No variables and no secrets.")}</Nothing>;
          return (
            <>
              {vars.length > 0 && (
                <ul className={styles.vars} aria-label={tx("Environment variables")}>
                  {vars.map((v) => (
                    <li key={`${v.container}/${v.name}`} className={styles.var}>
                      <span className={styles.varName}>{v.name}</span>
                      {v.source.kind === "secret" ? (
                        <Pill>{tx`Secret · ${v.source.name}`}</Pill>
                      ) : (
                        <Pill tone="quiet">{tx("Value")}</Pill>
                      )}
                      {containers.size > 1 && <span className={styles.varDetail}>{v.container}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {secrets.length > 0 && (
                <ul className={styles.list} aria-label={tx("Secrets")}>
                  {secrets.map((s) => (
                    <li key={s.name} className={styles.secret}>
                      <span className={styles.varName}>{s.name}</span>
                      {s.keyVaultUrl ? (
                        <span className={styles.muted} {...tooltipAttrs(s.keyVaultUrl, undefined, true)}>
                          {s.identity ? tx`Key Vault reference, read as ${s.identity}` : tx("Key Vault reference")}
                        </span>
                      ) : (
                        <span className={styles.muted}>{tx("Kept in the app")}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          );
        }}
      </ReadState>
    </Card>
  );
}

function Failures({ env, read, mine }: { env: string; read: Read<AzFailure[]>; mine: AzFailure[] | null }) {
  const tx = useTx();
  return (
    <Card
      title={tx("Failed requests")}
      sub={tx("the last 2 hours, from Application Insights")}
      actions={<InLink to={{ page: "trace", env, operationId: "" }}>{tx("Look up a request")}</InLink>}
    >
      <ReadState read={read} reading={tx("Reading the failed requests…")}>
        {() => <FailureList env={env} failures={mine ?? []} empty={tx("No failed requests in the last 2 hours.")} />}
      </ReadState>
    </Card>
  );
}

/** Failed requests, the most frequent first, each with a request to follow end to end. */
export function FailureList({ env, failures, empty }: { env: string; failures: readonly AzFailure[]; empty: string }) {
  const tx = useTx();
  if (!failures.length) return <Nothing>{empty}</Nothing>;
  return (
    <ul className={styles.list}>
      {failures.map((f) => {
        const last = timeOf(f.lastAt);
        return (
          <li key={`${f.operationName}/${f.resultCode}/${f.role}`} className={styles.failure}>
            <Mark state="failing" iconOnly tip={tx`Answered ${f.resultCode}`} />
            <span className={styles.failureName}>
              <b>{f.operationName}</b>
              <span className={styles.muted}>
                {f.problem ? tx`${f.role} · ${f.problem}, ${count(f.problemCount)} times` : f.role}
              </span>
            </span>
            <Pill tone="warning">{f.resultCode}</Pill>
            <span className={styles.failureCount}>
              {f.count === 1 ? tx("once") : tx`${count(f.count)} times`}
              {last !== null && <span className={styles.muted}>{tx`last ${clockOrDay(last)}`}</span>}
            </span>
            {f.sampleOperationId && (
              <InLink to={{ page: "trace", env, operationId: f.sampleOperationId }}>{tx("Follow one")}</InLink>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The app in a few lines, for the Lead: its state, revisions, replicas, the last hour and its failures. */
function appBrief(
  summary: AzAppSummary,
  envLabel: string,
  detail: AzAppDetail | null,
  failures: readonly AzFailure[] | null,
  health: { requests: number; failed: number; p95Ms: number | null } | undefined,
): string {
  const lines = [tx`${summary.role} (${summary.name}) in ${envLabel}: ${azStateWord(appState(summary))}.`];
  const revisions = (detail?.revisions ?? summary.revisions).filter((r) => r.active);
  for (const r of revisions)
    lines.push(
      tx`Revision ${r.name}: ${r.trafficWeight}% of traffic, ${azStateWord(revisionState(r))}, image ${r.image}.`,
    );
  if (detail) {
    const restarts = detail.replicas.reduce((sum, r) => sum + r.containers.reduce((n, c) => n + c.restartCount, 0), 0);
    lines.push(
      tx`${detail.replicas.length} replicas (min ${detail.scale.min}, max ${detail.scale.max}), ${restarts} restarts.`,
    );
  }
  if (health)
    lines.push(
      tx`In the last hour: ${count(health.requests)} requests, ${count(health.failed)} failed, p95 ${latency(health.p95Ms ?? 0)}.`,
    );
  for (const f of (failures ?? []).slice(0, 5))
    lines.push(
      f.problem
        ? tx`${f.operationName} answered ${f.resultCode} ${count(f.count)} times in 2 hours (${f.problem}); one of them: operation ${f.sampleOperationId}.`
        : tx`${f.operationName} answered ${f.resultCode} ${count(f.count)} times in 2 hours; one of them: operation ${f.sampleOperationId}.`,
    );
  return lines.join("\n");
}

/** Where the traffic of the app goes: a weight per active revision, adding up to 100. */
function TrafficDialog({
  target,
  revisions,
  prod,
  onClose,
}: {
  target: AppTarget;
  revisions: readonly AzRevision[];
  prod: boolean;
  onClose: () => void;
}) {
  const tx = useTx();
  const before: RevisionWeight[] = revisions.map((r) => ({ revision: r.name, weight: r.trafficWeight }));
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    Object.fromEntries(before.map((w) => [w.revision, String(w.weight)])),
  );
  const parsed = revisions.map((r) => ({ revision: r.name, weight: Number(weights[r.name] ?? "") }));
  const whole = parsed.every((w) => Number.isInteger(w.weight) && w.weight >= 0 && w.weight <= 100);
  const sum = parsed.reduce((n, w) => n + (Number.isFinite(w.weight) ? w.weight : 0), 0);
  const changed = parsed.some((w, i) => w.weight !== before[i]!.weight);
  const ok = whole && sum === 100 && changed;
  const go = () => {
    onClose();
    void askFirst(trafficSet(target, parsed, before), { prod });
  };
  return (
    <Dialog
      open
      title={tx`Move the traffic of ${target.app}`}
      width={520}
      onClose={onClose}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Continue…", role: "default", disabled: !ok, onClick: go },
      ]}
    >
      <div className={styles.dialog}>
        <p className={styles.dialogText}>
          {tx("How much of the traffic each active revision takes, in percent. The next step shows the az command.")}
        </p>
        <div className={styles.weights}>
          {revisions.map((r) => (
            <div key={r.name} className={styles.weight}>
              <Mark state={revisionState(r)} iconOnly />
              <span className={clsx(styles.mono, sections.clip)} title={r.name}>
                {ownPart(r.name)}
              </span>
              <Input
                type="number"
                min={0}
                max={100}
                step={1}
                className={styles.weightInput}
                aria-label={tx`Traffic to ${r.name}, in percent`}
                value={weights[r.name] ?? ""}
                onChange={(e) => setWeights({ ...weights, [r.name]: e.target.value })}
              />
              <Button
                size="small"
                variant="ghost"
                onClick={() =>
                  setWeights(Object.fromEntries(revisions.map((o) => [o.name, o.name === r.name ? "100" : "0"])))
                }
              >
                All Here
              </Button>
            </div>
          ))}
        </div>
        <p className={clsx(styles.dialogText, sum !== 100 && styles.warn)} role="status">
          {whole ? tx`Adds up to ${sum}%` : tx("Each weight is a whole number from 0 to 100.")}
        </p>
      </div>
    </Dialog>
  );
}

/** Which of the active revisions to restart. */
function RestartDialog({
  target,
  revisions,
  prod,
  onClose,
}: {
  target: AppTarget;
  revisions: readonly AzRevision[];
  prod: boolean;
  onClose: () => void;
}) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(
    () => [...revisions].sort((a, b) => b.trafficWeight - a.trafficWeight)[0]?.name ?? null,
  );
  return (
    <Dialog
      open
      title={tx`Restart a revision of ${target.app}`}
      width={480}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: "Continue…",
          role: "default",
          disabled: !picked,
          onClick: () => {
            onClose();
            if (picked) void askFirst(revisionRestart(target, picked), { prod });
          },
        },
      ]}
    >
      <div className={styles.dialog}>
        <RadioGroup
          aria-label={tx("Revision")}
          value={picked}
          onChange={setPicked}
          options={revisions.map((r) => ({
            value: r.name,
            label: r.name,
            detail: tx`${r.trafficWeight}% of traffic · ${r.replicas} replicas · ${azStateWord(revisionState(r))}`,
          }))}
        />
      </div>
    </Dialog>
  );
}

/** Which replica to open a console in. */
function ConsoleDialog({
  target,
  replicas,
  prod,
  onClose,
}: {
  target: AppTarget;
  replicas: readonly AzReplica[];
  prod: boolean;
  onClose: () => void;
}) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(() => replicas[0]?.name ?? null);
  const replica = replicas.find((r) => r.name === picked);
  return (
    <Dialog
      open
      title={tx`Open a console in ${target.app}`}
      width={480}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: "Continue…",
          role: "default",
          disabled: !replica,
          onClick: () => {
            onClose();
            if (replica)
              void askFirst(containerConsole(target, { revision: replica.revision, replica: replica.name }), { prod });
          },
        },
      ]}
    >
      <div className={styles.dialog}>
        <p className={styles.dialogText}>
          {tx("A shell in one replica, in a terminal tab. What you type there runs in the container.")}
        </p>
        <RadioGroup
          aria-label={tx("Replica")}
          value={picked}
          onChange={setPicked}
          options={replicas.map((r) => ({
            value: r.name,
            label: r.name,
            detail: tx`${r.revision} · ${r.runningState || azStateWord(replicaState(r))}`,
          }))}
        />
      </div>
    </Dialog>
  );
}
