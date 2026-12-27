/**
 * A Redis cache of an environment, read only: its SKU, version and how it is reached, and the last
 * two hours of memory, CPU, connected clients and cache hits and misses from Azure Monitor. Keys
 * and values are never read.
 */
import { tx, useTx } from "@/platform/i18n";
import type { AzMetricSeries, AzRedis } from "@/platform/ipc";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clock } from "../../shared/format";
import { Kpi } from "../parts/Kpi";
import { azStateWord } from "../parts/Mark";
import { count, percent, timeOf } from "../pages/numbers";
import {
  Card,
  Facts,
  Nothing,
  PageHead,
  ReadState,
  TopRow,
  useEnvLabel,
  useRead,
  type Read,
} from "../pages/ResourceFrame";
import { lastValue, levelState, resourcesOf, seriesNamed, seriesValues, sumValues } from "../pages/resourceModel";
import { azure } from "../api";
import { envOverview, go, useAzure, type ResourceRoute } from "../store";
import { resources } from "./api";
import { compact } from "./images";
import { provisionedState, ResourcePicker } from "./datastores";
import styles from "./datastores.module.css";

const METRICS = ["usedmemorypercentage", "percentProcessorTime", "connectedclients", "cachehits", "cachemisses"];
const WINDOW_MINUTES = 120;
const POINT_MINUTES = 5;

export function RedisPage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const overview = useAzure((s) => envOverview(s, env));
  const reading = useAzure((s) => s.overview.value === null && !s.overview.error);
  const caches = resourcesOf(overview, "redis");
  const known = route.name ? caches.find((r) => r.name === route.name) : caches[0];
  const name = route.name ?? known?.name ?? null;
  const read = useRead(name ? () => resources.redis(env, name) : null, `redis:${env}:${name}`);
  const id = known?.id ?? read.value?.id ?? null;
  const metrics = useRead(
    id ? () => azure.metrics(id, METRICS, WINDOW_MINUTES, POINT_MINUTES) : null,
    `redis-metrics:${id}`,
    true,
  );
  const cache = read.value;
  const state = cache ? provisionedState(cache.state) : null;

  const askLead = () => {
    if (!cache) return;
    askLeadAbout({ label: tx`${cache.name} in ${label}`, text: redisBrief(cache, label, metrics.value) });
  };

  return (
    <section className={styles.page} aria-label={tx`Redis in ${label}`}>
      <TopRow env={env} here={tx("Redis")} onEnv={(next) => go({ page: "redis", env: next })} />
      <PageHead
        state={state}
        title={cache ? tx`Redis: ${cache.name}` : tx("Redis")}
        line={
          cache
            ? [state && azStateWord(state), tx`Redis ${cache.version} · ${cache.sku} ${cache.size}`]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        actions={
          <Button size="small" disabled={!cache} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      <ResourcePicker
        resources={caches}
        picked={name}
        label={tx("Redis cache")}
        onPick={(next) => go({ page: "redis", env, name: next })}
      />
      {!name ? (
        <Card title={tx("Redis")}>
          <Nothing>{reading ? tx("Reading Azure…") : tx`No Redis cache in ${label}.`}</Nothing>
        </Card>
      ) : (
        <ReadState read={read} reading={tx("Reading the cache…")}>
          {(value) => (
            <>
              <Health read={metrics} />
              <Card title={tx("Cache and access")} foot={tx("Keys and values are never read, shown or sent anywhere.")}>
                <Facts
                  rows={[
                    [tx("SKU"), value.enterprise ? value.sku : `${value.sku} · ${value.size}`],
                    [tx("Version"), value.version || "–"],
                    [tx("State"), value.state],
                    [tx("Region"), value.location],
                    [tx("Host"), value.host],
                    [tx("TLS port"), value.sslPort === null ? "–" : String(value.sslPort)],
                    [tx("Port without TLS"), value.nonSslPort ? tx("Open") : tx("Closed")],
                    !!value.minTls && [tx("Lowest TLS"), value.minTls],
                    !!value.publicNetwork && [tx("Public network"), value.publicNetwork],
                    value.shards !== null && [tx("Shards"), String(value.shards)],
                    value.replicas !== null && [tx("Replicas"), String(value.replicas)],
                  ]}
                />
              </Card>
            </>
          )}
        </ReadState>
      )}
    </section>
  );
}

const timeAt = (series: AzMetricSeries | undefined, i: number) => {
  const at = timeOf(series?.points[i]?.t);
  return at === null ? "" : clock(at);
};

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v)}%`);

/** Hits of all lookups, `null` without any. */
const hitRate = (hits: number, misses: number) => (hits + misses > 0 ? hits / (hits + misses) : null);

function Health({ read }: { read: Read<AzMetricSeries[]> }) {
  const tx = useTx();
  return (
    <Card title={tx("The last 2 hours")} sub={tx("from Azure Monitor, a point every 5 minutes")}>
      <ReadState read={read} reading={tx("Reading the metrics…")}>
        {(all) => {
          const memory = seriesNamed(all, "usedmemorypercentage");
          const cpu = seriesNamed(all, "percentProcessorTime");
          const clients = seriesNamed(all, "connectedclients");
          const hits = seriesNamed(all, "cachehits");
          const misses = seriesNamed(all, "cachemisses");
          if (!memory && !cpu && !clients && !hits && !misses)
            return <Nothing>{tx("Azure Monitor has no metrics for this cache yet.")}</Nothing>;
          const memoryValues = seriesValues(memory, "maximum");
          const cpuValues = seriesValues(cpu, "maximum");
          const clientValues = seriesValues(clients, "maximum");
          const hitValues = seriesValues(hits, "total");
          const missValues = seriesValues(misses, "total");
          const rateValues = hitValues.map((h, i) => hitRate(h ?? 0, missValues[i] ?? 0));
          const memoryNow = lastValue(memoryValues);
          const cpuNow = lastValue(cpuValues);
          const clientsNow = lastValue(clientValues);
          const hitSum = sumValues(hitValues);
          const missSum = sumValues(missValues);
          const rate = hitRate(hitSum, missSum);
          return (
            <div className={styles.kpis}>
              <Kpi
                label={tx("Memory")}
                value={pct(memoryNow)}
                state={levelState(memoryNow, 75, 90)}
                detail={tx("used, now")}
                points={memoryValues}
                zero
                pointText={(i) => tx`${timeAt(memory, i)} · ${pct(memoryValues[i] ?? null)}`}
              />
              <Kpi
                label={tx("CPU")}
                value={pct(cpuNow)}
                state={levelState(cpuNow, 75, 90)}
                detail={tx("at most, now")}
                points={cpuValues}
                zero
                pointText={(i) => tx`${timeAt(cpu, i)} · ${pct(cpuValues[i] ?? null)}`}
              />
              <Kpi
                label={tx("Connected clients")}
                value={clientsNow === null ? "–" : count(Math.round(clientsNow))}
                detail={tx("at most, now")}
                points={clientValues}
                zero
                pointText={(i) => {
                  const time = timeAt(clients, i);
                  const clientCount = count(Math.round(clientValues[i] ?? 0));
                  return tx`${time} · ${clientCount} clients`;
                }}
              />
              <Kpi
                label={tx("Cache hits")}
                value={rate === null ? "–" : percent(rate)}
                detail={tx`${compact(hitSum)} hits, ${compact(missSum)} misses in 2 hours`}
                points={rateValues}
                zero
                pointText={(i) => {
                  const time = timeAt(hits, i);
                  const hitCount = compact(hitValues[i] ?? 0);
                  const missCount = compact(missValues[i] ?? 0);
                  return tx`${time} · ${hitCount} hits, ${missCount} misses`;
                }}
              />
            </div>
          );
        }}
      </ReadState>
    </Card>
  );
}

/** The cache in a few lines, for the Lead: what it is and how busy. */
function redisBrief(cache: AzRedis, envLabel: string, all: AzMetricSeries[] | null): string {
  const lines = [
    tx`Redis cache ${cache.name} in ${envLabel}: ${cache.state}, Redis ${cache.version}, ${cache.sku} ${cache.size}.`,
  ];
  if (all) {
    const memory = lastValue(seriesValues(seriesNamed(all, "usedmemorypercentage"), "maximum"));
    const clients = lastValue(seriesValues(seriesNamed(all, "connectedclients"), "maximum"));
    const hits = sumValues(seriesValues(seriesNamed(all, "cachehits"), "total"));
    const misses = sumValues(seriesValues(seriesNamed(all, "cachemisses"), "total"));
    if (memory !== null) lines.push(tx`Memory used now: ${Math.round(memory)}%.`);
    if (clients !== null) lines.push(tx`Connected clients now: ${Math.round(clients)}.`);
    lines.push(tx`In 2 hours: ${hits} cache hits, ${misses} misses.`);
  }
  return lines.join("\n");
}
