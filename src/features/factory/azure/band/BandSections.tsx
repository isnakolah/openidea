/**
 * The live band's sections for one ticket's change in one environment: the map of what it touches,
 * the requests of those apps, what it changed, testing it there, and the config it lives with.
 * Each reads only while it shows, one bounded query at a time.
 */
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { AzConfigChange, AzConfigKeyRow, AzEnvOverview, TaskCard } from "@/platform/ipc";
import { Button } from "@/ui";
import { clockOrDay } from "../../shared/format";
import { loadTask, useFactory } from "../../store";
import { flowsOf } from "../../task/flows";
import { askKey, useFlowAsks } from "../../task/flowActions";
import { azure } from "../api";
import type { Delivery } from "../delivery";
import { openAzure, showRun } from "../open";
import { InLink, opensText } from "../parts/InLink";
import { Mark, azStateWord } from "../parts/Mark";
import { latency } from "../pages/numbers";
import { ReadState } from "../pages/ReadState";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel, useAzure, type AzureRoute } from "../store";
import { band } from "./api";
import { changedRows, type ChangeKind } from "./changed";
import { FitWidth } from "./FitWidth";
import { appOfRole, touchedIds } from "./graph";
import type { EndpointRow, RequestRow } from "./kql";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "./ListTools";
import { MapView } from "./MapView";
import { activeEdges, busyNow, revisionShort } from "./rewind";
import { useMapGraph, useRewind } from "./useMap";
import { compact } from "./words";
import styles from "./sections.module.css";

const open = (route: AzureRoute) => void openAzure(route);

// Map

export function BandMap({ env, roles }: { env: AzEnvOverview; roles: readonly string[] }) {
  const tx = useTx();
  const paused = useAzure((s) => s.paused);
  const label = envLabel(env);
  const insights = env.resources.some((r) => r.kind === "appInsights");
  const { rows, graph } = useMapGraph(insights ? env : null);
  const { rewind } = useRewind(insights ? env.name : null);
  if (!insights)
    return (
      <p className={styles.say}>
        {tx`${label} has no Application Insights: the map is drawn from the requests and dependencies it records.`}
      </p>
    );
  return (
    <ReadState reading={rows} retry={rows.retry}>
      {() => {
        if (!graph) return null;
        const touched = touchedIds(graph, roles);
        const last = rewind ? rewind.steps.length - 1 : -1;
        const active = rewind ? activeEdges(graph, rewind, last) : null;
        const busy = rewind ? busyNow(rewind) : false;
        const requests = compact(graph.requests);
        return (
          <>
            <div className={styles.mapScroll}>
              <FitWidth width={graph.width} height={graph.height}>
                <MapView
                  graph={graph}
                  env={env.name}
                  label={tx`System map of ${label}, last 24 hours`}
                  touched={touched}
                  active={active}
                  moving={busy && !paused}
                  onOpen={open}
                />
              </FitWidth>
            </div>
            <div className={styles.legend}>
              {touched.size > 0 && (
                <span className={styles.legendItem}>
                  <i className={styles.swatchMine} aria-hidden="true" />
                  {tx("This change touches it")}
                </span>
              )}
              {(["healthy", "watch", "failing"] as const).map((s) => (
                <span key={s} className={styles.legendItem}>
                  <Mark state={s} iconOnly size={12} tip={null} label="" />
                  {azStateWord(s)}
                </span>
              ))}
              <span className={styles.legendItem}>
                <i className={styles.swatchAsync} aria-hidden="true" />
                {tx("Async (Service Bus)")}
              </span>
              <span>
                {graph.requests === 0
                  ? tx("No requests in the last 24 h: the apps are drawn from the environment.")
                  : busy
                    ? tx`Last 24 h · ${requests} requests`
                    : tx`Last 24 h · ${requests} requests · quiet now`}
              </span>
              {graph.folded > 0 && <span>{tx`${graph.folded} least called services are folded into one box`}</span>}
            </div>
          </>
        );
      }}
    </ReadState>
  );
}

// Requests

const REQUEST_STEP = 25;

/** Who sent a request: the app whose call it answered, Service Bus, a browser, or someone outside. */
function senderOf(r: RequestRow, env: AzEnvOverview, tx: ReturnType<typeof useTx>): string {
  if (r.sender) return appOfRole(r.sender, env.apps)?.role || r.sender;
  if (r.code === "0" || r.name.startsWith("ServiceBus") || r.name.startsWith("process ")) return tx("Service Bus");
  if (r.client.toLowerCase() === "browser") return tx("Browser");
  return tx("Outside");
}

/** The revision a replica belongs to: `ca-x-api--0000100-7d9c…` → `0000100`. */
function revisionOf(r: RequestRow, env: AzEnvOverview): string {
  const app = appOfRole(r.role, env.apps);
  const revision = app?.revisions.find((v) => r.instance.startsWith(v.name));
  if (revision) return revisionShort(revision.name);
  const cut = r.instance.lastIndexOf("--");
  return cut >= 0 ? (r.instance.slice(cut + 2).split("-")[0] ?? "") : r.version;
}

export function BandRequests({ env, roles }: { env: AzEnvOverview; roles: readonly string[] }) {
  const tx = useTx();
  const key = `band requests ${env.name} ${roles.join(",")}`;
  const reading = useAzureRead(roles.length ? key : null, () => band.requests(env.name, roles), 60_000);
  const [filter, setFilter] = useListFilter("band.requests");
  const [shown, more] = usePaged(REQUEST_STEP, `${key}\n${filter}`);
  const names = roles.map((r) => appOfRole(r, env.apps)?.role || r).join(", ");
  if (!roles.length) return <p className={styles.say}>{tx("This change touches no app in this environment.")}</p>;
  return (
    <ReadState
      reading={reading}
      retry={reading.retry}
      isEmpty={(rows) => rows.length === 0}
      empty={tx`No request reached ${names} in the last 24 h.`}
    >
      {(rows) => {
        const failed = rows.filter((r) => r.failed).length;
        const list = filtered(rows, filter, (r) => `${r.name} ${r.code} ${r.role} ${r.sender}`);
        return (
          <>
            <div className={styles.bar}>
              <p className={styles.say}>
                {failed
                  ? tx`The newest ${rows.length} requests of ${names}, last 24 h · ${failed} failed`
                  : tx`The newest ${rows.length} requests of ${names}, last 24 h · none failed`}
              </p>
              <span className={styles.grow} />
              {rows.length > FILTER_FROM && (
                <FilterBox value={filter} onChange={setFilter} label={tx("Filter requests")} />
              )}
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{tx("When")}</th>
                    <th scope="col">{tx("Sent by")}</th>
                    <th scope="col">{tx("Request")}</th>
                    <th scope="col">{tx("Status")}</th>
                    <th scope="col">{tx("Took")}</th>
                    <th scope="col">{tx("Revision")}</th>
                    <th scope="col">{tx("Trace")}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, shown).map((r) => {
                    const at = Date.parse(r.at);
                    const route: AzureRoute = { page: "trace", env: env.name, operationId: r.operationId };
                    return (
                      <tr key={`${r.operationId} ${r.at} ${r.name}`}>
                        <td className={styles.mono}>{Number.isNaN(at) ? "" : clockOrDay(at)}</td>
                        <td>{senderOf(r, env, tx)}</td>
                        <td title={r.name}>{r.name}</td>
                        <td className={clsx(r.failed ? styles.bad : Number(r.code) >= 400 && styles.warn)}>{r.code}</td>
                        <td>{latency(r.ms)}</td>
                        <td className={styles.mono}>{revisionOf(r, env)}</td>
                        <td>
                          {r.operationId && (
                            <InLink onOpen={() => open(route)} opens={opensText(route)}>
                              {tx("Follow it")}
                            </InLink>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ShowMore left={list.length - shown} step={REQUEST_STEP} onMore={more} />
          </>
        );
      }}
    </ReadState>
  );
}

// What it changed

/** The key-values each environment the change reached changed since the merge; read on open and every 5 minutes. */
function useConfigChanges(pr: number, envs: readonly string[], since: string) {
  return useAzureRead(
    envs.length ? `band changes ${pr} ${envs.join(",")} ${since}` : null,
    async () => {
      const config: Record<string, AzConfigChange[]> = {};
      const errors: string[] = [];
      await Promise.all(
        envs.map(async (env) => {
          try {
            config[env] = (await band.configChanges(env, since)).changes;
          } catch (e) {
            config[env] = [];
            errors.push(`${env}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }),
      );
      return { config, errors };
    },
    300_000,
  );
}

const DAY_MS = 24 * 60 * 60_000;
/** App Configuration keeps 7 days of history: an older merge is read from there. */
const sinceOf = (mergedAt: number | null) =>
  new Date(Math.max(mergedAt ?? 0, Date.now() - 7 * DAY_MS)).toISOString().replace(/\.\d+Z$/, "Z");

const KINDS: Readonly<Record<ChangeKind, string>> = {
  code: "Code",
  pipeline: "Pipeline",
  deploy: "Deploy",
  config: "Config",
};

const CHANGE_STEP = 30;

interface ChangeProps {
  card: TaskCard;
  pr: number;
  mergeCommit: string | null;
  delivery: Delivery;
  envs: readonly AzEnvOverview[];
}

export function BandChanged({ card, pr, mergeCommit, delivery, envs }: ChangeProps) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const mergedAt = card.state === "done" && card.sinceMs > 0 ? card.sinceMs : null;
  const reached = delivery.envs.filter((e) => e.state !== "notYet").map((e) => e.name);
  const since = useMemo(() => sinceOf(mergedAt), [mergedAt]);
  const changes = useConfigChanges(pr, reached, since);
  const [shown, more] = usePaged(CHANGE_STEP, String(pr));
  const label = (name: string) => {
    const env = config?.environments.find((e) => e.name === name);
    return env ? envLabel(env) : name;
  };
  const rows = changedRows({
    pr,
    title: card.title,
    mergedAt,
    mergeCommit,
    delivery,
    envs,
    config: changes.value?.config ?? {},
    label,
  });
  return (
    <>
      <ul className={styles.changes} aria-label={tx("What it changed")}>
        {rows.slice(0, shown).map((r) => {
          const opens =
            r.run !== null
              ? { onOpen: () => void showRun(r.run!), opens: tx`Opens run ${r.run} in Pipelines` }
              : r.app && r.env
                ? (() => {
                    const route: AzureRoute = { page: "app", env: r.env, name: r.app };
                    return { onOpen: () => open(route), opens: opensText(route) };
                  })()
                : null;
          return (
            <li key={r.key} className={styles.change}>
              <time className={styles.changeTime}>{r.at === null ? "" : clockOrDay(r.at)}</time>
              <span className={styles.kind}>{tx(KINDS[r.kind])}</span>
              <span className={styles.changeText}>
                <span className={styles.changeTitle} title={r.title}>
                  {r.state && <Mark state={r.state} iconOnly size={12} />} {r.title}
                </span>
                {r.detail && (
                  <span className={styles.changeDetail} title={r.detail}>
                    {r.detail}
                  </span>
                )}
              </span>
              <span>{opens && <InLink {...opens}>{tx("Open")}</InLink>}</span>
            </li>
          );
        })}
      </ul>
      <ShowMore left={rows.length - shown} step={CHANGE_STEP} onMore={more} />
      {changes.busy && !changes.value && <p className={styles.say}>{tx("Reading App Configuration changes…")}</p>}
      {changes.error && <p className={clsx(styles.say, styles.sayDanger)}>{changes.error}</p>}
      {changes.value?.errors.map((e) => (
        <p key={e} className={clsx(styles.say, styles.sayDanger)}>
          {tx`App Configuration could not be read: ${e}`}
        </p>
      ))}
      <p className={styles.say}>
        {tx(
          "Config rows are every key changed where the change runs since it was merged, from App Configuration's history; whoever changed them.",
        )}
      </p>
    </>
  );
}

// Test it here

/** The task's flows, from its detail; it is read once if the board has not read it yet. */
function useFlows(task: number) {
  const detail = useFactory((s) => s.details.get(task) ?? null);
  useEffect(() => {
    if (!detail) void loadTask(task).catch(() => undefined);
  }, [task, detail]);
  return detail ? flowsOf(detail) : null;
}

interface TestProps {
  card: TaskCard;
  delivery: Delivery;
  envs: readonly AzEnvOverview[];
  roles: readonly string[];
  /** The environment picked in the band: its endpoints are offered when the task has no flows. */
  env: AzEnvOverview;
}

export function BandTest({ card, delivery, envs, roles, env }: TestProps) {
  const tx = useTx();
  const flows = useFlows(card.id);
  const asks = useFlowAsks((s) => s.byFlow);
  const [asking, setAsking] = useState<string | null>(null);
  const places = delivery.envs.filter((e) => e.state !== "notYet");
  const run = async (name: string) => {
    setAsking(null);
    for (const flow of flows ?? [])
      // oxlint-disable-next-line no-await-in-loop -- flows run one after the other, as the Lead runs them
      await executeAction("factory.flows.run", { task: card.id, file: flow.file, env: name });
  };
  if (!places.length)
    return <p className={styles.say}>{tx("The change runs nowhere yet: there is no place to test it.")}</p>;
  return (
    <>
      <div className={styles.places}>
        {places.map((p) => {
          const live = envs.find((e) => e.name === p.name);
          const hosts = (live?.apps ?? [])
            .filter((a) => a.fqdn && roles.some((r) => r.toLowerCase() === a.name.toLowerCase()))
            .map((a) => a.fqdn!);
          const word =
            p.state === "failing"
              ? tx("Runs, failing")
              : p.state === "waits"
                ? tx("Waits")
                : tx("This change runs here");
          const label = p.label;
          return (
            <div key={p.name} className={styles.place}>
              <span className={styles.placeHead}>
                <b>{label}</b>
                <Mark state={p.state} size={12} label={word} />
              </span>
              {hosts.map((h) => (
                <span key={h} className={styles.mono}>{`https://${h}`}</span>
              ))}
              {p.prod ? (
                <span className={styles.muted}>{tx("Flows are not run on prod: they write test data.")}</span>
              ) : flows === null ? (
                <span className={styles.muted}>{tx("Reading the task's flows…")}</span>
              ) : flows.length === 0 ? null : asking === p.name ? (
                <span className={styles.confirm} role="group" aria-label={tx("Run the flows?")}>
                  <span>
                    {flows.length === 1
                      ? tx`Runs 1 flow against ${label} with the HTTP environment ${p.name}. It writes test data there.`
                      : tx`Runs ${flows.length} flows against ${label} with the HTTP environment ${p.name}. They write test data there.`}
                  </span>
                  <Button size="small" variant="primary" onClick={() => void run(p.name)}>
                    Run
                  </Button>
                  <Button size="small" onClick={() => setAsking(null)}>
                    Cancel
                  </Button>
                </span>
              ) : (
                <span className={styles.actions}>
                  <Button size="small" onClick={() => setAsking(p.name)}>
                    {tx`Run its flows on ${label}…`}
                  </Button>
                  {flows.map((f) => {
                    const ask = asks[askKey({ task: card.id, file: f.file })];
                    if (!ask) return null;
                    const said =
                      ask.state === "running"
                        ? tx`${f.file}: running`
                        : ask.state === "noApi"
                          ? tx`${f.file}: the API did not answer`
                          : tx`${f.file}: ${ask.why ?? tx("failed")}`;
                    return (
                      <span key={f.file} className={ask.state === "failed" ? styles.bad : styles.muted}>
                        {said}
                      </span>
                    );
                  })}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {flows !== null && flows.length === 0 && <Endpoints env={env} roles={roles} />}
      <p className={styles.say}>
        {tx(
          "Running flows writes test data, so it asks first. What they send shows up under Requests once Application Insights records it.",
        )}
      </p>
    </>
  );
}

/** A `.http` file of the endpoints the change's apps answered: GETs ready to send, the rest as notes. */
export function httpText(rows: readonly EndpointRow[], env: AzEnvOverview): string {
  const lines = [`# ${envLabel(env)}: the endpoints called over the last day`, ""];
  for (const r of rows) {
    const app = appOfRole(r.role, env.apps);
    const [method = "GET", ...rest] = r.name.split(" ");
    const path = rest.join(" ") || "/";
    const base = app?.fqdn ? `https://${app.fqdn}` : "{{host}}";
    lines.push(`### ${r.name}`);
    if (method.toUpperCase() === "GET") lines.push(`GET ${base}${path}`, "");
    else lines.push(`# ${method} ${base}${path} needs a body: write it before sending.`, "");
  }
  return lines.join("\n");
}

function Endpoints({ env, roles }: { env: AzEnvOverview; roles: readonly string[] }) {
  const tx = useTx();
  const reading = useAzureRead(roles.length ? `band endpoints ${env.name} ${roles.join(",")}` : null, () =>
    band.endpoints(env.name, roles),
  );
  const label = envLabel(env);
  if (!roles.length) return null;
  return (
    <section className={styles.content} aria-label={tx("Endpoints")}>
      <p
        className={styles.say}
      >{tx`The task has no flows. These endpoints of its apps were called in ${label} over the last day:`}</p>
      <ReadState
        reading={reading}
        retry={reading.retry}
        isEmpty={(rows) => rows.length === 0}
        empty={tx("None was called in the last 24 h.")}
      >
        {(rows) => (
          <>
            <ul className={styles.list}>
              {rows.slice(0, 12).map((r) => (
                <li key={`${r.role} ${r.name}`} className={styles.listRow}>
                  <Mark state={r.failed > 0 ? "watch" : "healthy"} iconOnly size={12} />
                  <span className={styles.mono}>{r.name}</span>
                  <span className={styles.muted}>
                    {r.failed
                      ? tx`${compact(r.calls)} calls, ${compact(r.failed)} failed`
                      : tx`${compact(r.calls)} calls`}
                  </span>
                </li>
              ))}
            </ul>
            <span className={styles.actions}>
              <Button size="small" onClick={() => void executeAction("http.newRequest", { text: httpText(rows, env) })}>
                Open as HTTP Requests
              </Button>
            </span>
          </>
        )}
      </ReadState>
    </section>
  );
}

// Config

const CONFIG_STEP = 50;

function cellText(row: AzConfigKeyRow, env: string, tx: ReturnType<typeof useTx>): { text: string; tip?: string } {
  const cell = row.cells.find((c) => c.env === env);
  if (!cell?.present) return { text: "–" };
  if (cell.keyVaultRef) return { text: tx("Key Vault reference"), tip: cell.keyVaultRef };
  if (cell.masked) return { text: tx("hidden") };
  const value = cell.value ?? "";
  return { text: value === "" ? tx("empty") : value, tip: value };
}

export function BandConfig({ pr, card, delivery }: { pr: number; card: TaskCard; delivery: Delivery }) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const names = (config?.environments ?? []).map((e) => e.name);
  const keys = useAzureRead(names.length ? `band config ${names.join(",")}` : null, () => azure.configKeys(names));
  const mergedAt = card.state === "done" && card.sinceMs > 0 ? card.sinceMs : null;
  const since = useMemo(() => sinceOf(mergedAt), [mergedAt]);
  const reached = delivery.envs.filter((e) => e.state !== "notYet").map((e) => e.name);
  const changes = useConfigChanges(pr, reached, since);
  const [filter, setFilter] = useListFilter("band.config");
  const [shown, more] = usePaged(CONFIG_STEP, filter);
  const changed = new Set(
    Object.values(changes.value?.config ?? {})
      .flat()
      .map((c) => `${c.key}\n${c.label ?? ""}`),
  );
  return (
    <ReadState
      reading={keys}
      retry={keys.retry}
      isEmpty={(c) => c.keys.length === 0}
      empty={tx("No environment has App Configuration keys.")}
    >
      {(compare) => {
        const mine = (r: AzConfigKeyRow) => changed.has(`${r.key}\n${r.label ?? ""}`);
        const rows = filtered(
          [...compare.keys].sort((a, b) => Number(mine(b)) - Number(mine(a)) || a.key.localeCompare(b.key)),
          filter,
          (r) => `${r.key} ${r.label ?? ""}`,
        );
        return (
          <>
            <div className={styles.bar}>
              <p className={styles.say}>
                {changed.size
                  ? tx`${changed.size} keys changed where it runs since the merge come first. Secret values are never shown, copied or sent to an agent.`
                  : tx(
                      "No key changed where it runs since the merge. Secret values are never shown, copied or sent to an agent.",
                    )}
              </p>
              <span className={styles.grow} />
              {compare.keys.length > FILTER_FROM && (
                <FilterBox value={filter} onChange={setFilter} label={tx("Filter settings")} />
              )}
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{tx("Setting")}</th>
                    {compare.envs.map((e) => {
                      const env = config?.environments.find((x) => x.name === e);
                      return (
                        <th key={e} scope="col">
                          {env ? envLabel(env) : e}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map((r) => (
                    <tr key={`${r.key}\n${r.label ?? ""}`} className={clsx(mine(r) && styles.mine)}>
                      <td title={r.label ? `${r.key} (${r.label})` : r.key}>
                        <span className={styles.mono}>{r.key}</span>
                        {r.label && <span className={styles.muted}>{` ${r.label}`}</span>}
                      </td>
                      {compare.envs.map((e) => {
                        const { text, tip } = cellText(r, e, tx);
                        return (
                          <td key={e} className={styles.mono} title={tip}>
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ShowMore left={rows.length - shown} step={CONFIG_STEP} onMore={more} />
          </>
        );
      }}
    </ReadState>
  );
}
