/**
 * The PostgreSQL flexible servers of an environment: the chosen server's facts (version, size,
 * high availability, backups, how one signs in), its databases, and the last hour of CPU, memory,
 * connections, storage and IOPS from Azure Monitor, and its slow queries from Query Store. A
 * database the Database tool window has a data source for opens there; nothing here writes to the
 * server except, after asking, the `az` command that turns Query Store on.
 */
import clsx from "clsx";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, type AzMetricSeries, type AzPostgresServer } from "@/platform/ipc";
import { Button } from "@/ui";
import { maybeDatabaseService } from "@/workbench/contributions";
import { askLeadAbout } from "../../board/leadAsk";
import { clock } from "../../shared/format";
import { azure } from "../api";
import { Kpi } from "../parts/Kpi";
import { Mark, azStateWord } from "../parts/Mark";
import { PgInsights } from "../resources/postgres";
import { go, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import {
  Card,
  Facts,
  Nothing,
  PageHead,
  ReadState,
  TopRow,
  useEnvLabel,
  useIsProd,
  useRead,
  type Read,
} from "./ResourceFrame";
import { lastValue, levelState, seriesNamed, seriesValues, serverState, sourceFor } from "./resourceModel";
import styles from "./PostgresPage.module.css";

const METRICS = ["cpu_percent", "memory_percent", "active_connections", "storage_percent", "iops"];
const WINDOW_MINUTES = 60;
const POINT_MINUTES = 5;

export function PostgresPage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const prod = useIsProd(env);
  const read = useRead(() => azure.postgres(env), `postgres:${env}`);
  const servers = read.value;
  const server = servers ? (route.name ? servers.find((s) => s.name === route.name) : servers[0]) : undefined;
  const id = server?.id ?? null;
  const metrics = useRead(
    id ? () => azure.metrics(id, METRICS, WINDOW_MINUTES, POINT_MINUTES) : null,
    `pg:${id}`,
    true,
  );
  const database = maybeDatabaseService();
  const sources = useRead(database ? () => call(commands.dbSources()) : null, "db-sources");
  const state = server ? serverState(server.state) : null;

  const askLead = () => {
    if (!server) return;
    askLeadAbout({
      label: tx`${server.name} in ${label}`,
      text: [
        tx`PostgreSQL flexible server ${server.name} in ${label}: ${server.state}, version ${server.version}, ${server.tier} ${server.sku}.`,
        tx`High availability ${server.haMode}, ${server.storageGb} GB of storage, backups kept ${server.backupRetentionDays} days.`,
        tx`Databases: ${server.databases.join(", ") || "–"}.`,
        metricsLine(metrics.value),
      ]
        .filter(Boolean)
        .join("\n"),
    });
  };

  return (
    <section className={styles.page} aria-label={tx`PostgreSQL in ${label}`}>
      <TopRow env={env} here={tx("PostgreSQL")} onEnv={(next) => go({ page: "postgres", env: next })} />
      <PageHead
        state={state}
        title={server ? tx`PostgreSQL: ${server.name}` : tx("PostgreSQL")}
        line={
          server &&
          [state && azStateWord(state), tx`PostgreSQL ${server.version} · Flexible Server · ${server.sku}`]
            .filter(Boolean)
            .join(" · ")
        }
        actions={
          <Button size="small" disabled={!server} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      {servers && servers.length > 1 && (
        <div role="group" aria-label={tx("Server")} className={styles.servers}>
          {servers.map((s) => (
            <button
              key={s.id}
              type="button"
              className={styles.server}
              aria-pressed={s === server}
              onClick={() => go({ page: "postgres", env, name: s.name })}
            >
              <Mark state={serverState(s.state)} iconOnly tip={null} />
              {s.name}
            </button>
          ))}
        </div>
      )}
      <ReadState read={read} reading={tx("Reading PostgreSQL…")}>
        {(all) =>
          !server ? (
            <Card title={tx("Server")}>
              <Nothing>
                {all.length && route.name
                  ? tx`${route.name} is not a PostgreSQL server of ${label}.`
                  : tx`No PostgreSQL flexible server in ${label}.`}
              </Nothing>
            </Card>
          ) : (
            <>
              <Health read={metrics} />
              <PgInsights key={server.id} env={env} server={server} prod={prod} />
              <div className={styles.columns}>
                <Databases server={server} sources={sources.value} />
                <ServerFacts server={server} />
              </div>
            </>
          )
        }
      </ReadState>
    </section>
  );
}

function metricsLine(all: AzMetricSeries[] | null): string {
  if (!all) return "";
  const now = (name: string) => {
    const value = lastValue(seriesValues(seriesNamed(all, name), "average"));
    return value === null ? null : Math.round(value);
  };
  const cpu = now("cpu_percent");
  const memory = now("memory_percent");
  const connections = now("active_connections");
  const storage = now("storage_percent");
  const said = [
    cpu !== null && tx`CPU ${cpu}%`,
    memory !== null && tx`memory ${memory}%`,
    connections !== null && tx`${connections} connections`,
    storage !== null && tx`storage ${storage}% used`,
  ].filter(Boolean);
  return said.length ? tx`Now: ${said.join(", ")}.` : "";
}

const timeAt = (series: AzMetricSeries | undefined, i: number) => {
  const at = timeOf(series?.points[i]?.t);
  return at === null ? "" : clock(at);
};

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v)}%`);

function Health({ read }: { read: Read<AzMetricSeries[]> }) {
  const tx = useTx();
  return (
    <Card title={tx("The last hour")} sub={tx("from Azure Monitor, a point every 5 minutes")}>
      <ReadState read={read} reading={tx("Reading the metrics…")}>
        {(all) => {
          const cpu = seriesNamed(all, "cpu_percent");
          const memory = seriesNamed(all, "memory_percent");
          const connections = seriesNamed(all, "active_connections");
          const storage = seriesNamed(all, "storage_percent");
          const iops = seriesNamed(all, "iops");
          const iopsValues = seriesValues(iops, "average");
          const iopsNow = lastValue(iopsValues);
          const cpuValues = seriesValues(cpu, "average");
          const memoryValues = seriesValues(memory, "average");
          const connectionValues = seriesValues(connections, "maximum");
          const storageValues = seriesValues(storage, "maximum");
          const cpuNow = lastValue(cpuValues);
          const memoryNow = lastValue(memoryValues);
          const connectionsNow = lastValue(connectionValues);
          const storageNow = lastValue(storageValues);
          if (!cpu && !memory && !connections && !storage)
            return <Nothing>{tx("Azure Monitor has no metrics for this server yet.")}</Nothing>;
          return (
            <div className={styles.kpis}>
              <Kpi
                label={tx("CPU")}
                value={pct(cpuNow)}
                state={levelState(cpuNow, 75, 90)}
                detail={tx("average, now")}
                points={cpuValues}
                zero
                pointText={(i) => tx`${timeAt(cpu, i)} · ${pct(cpuValues[i] ?? null)}`}
              />
              <Kpi
                label={tx("Memory")}
                value={pct(memoryNow)}
                state={levelState(memoryNow, 75, 90)}
                detail={tx("average, now")}
                points={memoryValues}
                zero
                pointText={(i) => tx`${timeAt(memory, i)} · ${pct(memoryValues[i] ?? null)}`}
              />
              <Kpi
                label={tx("Connections")}
                value={connectionsNow === null ? "–" : count(Math.round(connectionsNow))}
                detail={tx("active, at most in the last 5 minutes")}
                points={connectionValues}
                zero
                pointText={(i) => {
                  const time = timeAt(connections, i);
                  const connectionCount = count(Math.round(connectionValues[i] ?? 0));
                  return tx`${time} · ${connectionCount} connections`;
                }}
              />
              <Kpi
                label={tx("Storage")}
                value={pct(storageNow)}
                state={levelState(storageNow, 80, 90)}
                detail={tx("of the storage used")}
                points={storageValues}
                zero
                pointText={(i) => tx`${timeAt(storage, i)} · ${pct(storageValues[i] ?? null)}`}
              />
              <Kpi
                label={tx("IOPS")}
                value={iopsNow === null ? "–" : count(Math.round(iopsNow))}
                detail={tx("average, now")}
                points={iopsValues}
                zero
                pointText={(i) => {
                  const time = timeAt(iops, i);
                  const value = count(Math.round(iopsValues[i] ?? 0));
                  return tx`${time} · ${value} IOPS`;
                }}
              />
            </div>
          );
        }}
      </ReadState>
    </Card>
  );
}

function Databases({
  server,
  sources,
}: {
  server: AzPostgresServer;
  sources: { id: string; host: string; database: string; name: string }[] | null;
}) {
  const tx = useTx();
  const service = maybeDatabaseService();
  const open = (id: string) => void service?.openConsole(id);
  const anySource = service && sources ? sourceFor(sources, server.fqdn) : undefined;
  return (
    <Card
      title={tx("Databases")}
      sub={server.databases.length === 1 ? tx("One database") : tx`${server.databases.length} databases`}
      actions={
        anySource && (
          <Button size="small" variant="ghost" icon="toolwindow-database" onClick={() => open(anySource.id)}>
            Open in the Database Tool Window
          </Button>
        )
      }
    >
      {server.databases.length === 0 ? (
        <Nothing>{tx("No databases besides the server's own.")}</Nothing>
      ) : (
        <ul className={styles.list}>
          {server.databases.map((db) => {
            const source = service && sources ? sourceFor(sources, server.fqdn, db) : undefined;
            const exact = source && source.database === db ? source : undefined;
            return (
              <li key={db} className={styles.database}>
                <span className={styles.mono}>{db}</span>
                {exact ? (
                  <Button
                    size="small"
                    variant="ghost"
                    onClick={() => open(exact.id)}
                    title={tx`Opens ${exact.name} in the Database tool window`}
                  >
                    Open Console
                  </Button>
                ) : (
                  <span className={styles.muted}>
                    {anySource ? "" : tx("No data source in the Database tool window")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ServerFacts({ server }: { server: AzPostgresServer }) {
  const tx = useTx();
  const signIn = [server.entraAuth && tx("Microsoft Entra"), server.passwordAuth && tx("password")].filter(Boolean);
  const ha = server.haMode.toLowerCase();
  return (
    <Card
      title={tx("Server and access")}
      className={styles.facts}
      foot={tx(
        "No writes from the IDE. Schema changes ship as migrations; restores and server settings through your infrastructure code.",
      )}
    >
      <Facts
        rows={[
          [tx("Version"), tx`PostgreSQL ${server.version}`],
          [tx("Tier and size"), `${server.tier} · ${server.sku}`],
          [tx("State"), server.state],
          [tx("High availability"), !ha || ha === "disabled" ? tx("Off") : server.haMode],
          [tx("Storage"), tx`${server.storageGb} GB`],
          [tx("Backups"), tx`kept ${server.backupRetentionDays} days`],
          [tx("Host"), <span className={clsx(styles.mono, styles.wrap)}>{server.fqdn}</span>],
          [tx("Sign-in"), signIn.length ? signIn.join(" · ") : tx("None enabled")],
        ]}
      />
    </Card>
  );
}
