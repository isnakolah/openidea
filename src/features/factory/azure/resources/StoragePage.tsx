/**
 * A storage account of an environment, read only: its kind, SKU and access settings, the names of
 * its containers, queues, tables and file shares, and the last day of capacity and transactions
 * from Azure Monitor. No blob, message or row is read.
 */
import type { ReactNode } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { AzMetricSeries, AzStorage } from "@/platform/ipc";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { bytes, clock } from "../../shared/format";
import { azure } from "../api";
import { Kpi } from "../parts/Kpi";
import { azStateWord } from "../parts/Mark";
import { timeOf } from "../pages/numbers";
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
import { envOverview, go, useAzure, type ResourceRoute } from "../store";
import { resources } from "./api";
import { NameList, provisionedState, ResourcePicker } from "./datastores";
import { compact } from "./images";
import styles from "./datastores.module.css";

const METRICS = ["UsedCapacity", "Transactions", "Ingress", "Egress", "Availability"];
const WINDOW_MINUTES = 24 * 60;
const POINT_MINUTES = 60;

export function StoragePage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const overview = useAzure((s) => envOverview(s, env));
  const reading = useAzure((s) => s.overview.value === null && !s.overview.error);
  const accounts = resourcesOf(overview, "storage");
  const known = route.name ? accounts.find((r) => r.name === route.name) : accounts[0];
  const name = route.name ?? known?.name ?? null;
  const read = useRead(name ? () => resources.storage(env, name) : null, `storage:${env}:${name}`);
  const id = known?.id ?? read.value?.id ?? null;
  // Storage metrics come by the hour: read with the page, not with every refresh of the view.
  const metrics = useRead(
    id ? () => azure.metrics(id, METRICS, WINDOW_MINUTES, POINT_MINUTES) : null,
    `storage-metrics:${id}`,
  );
  const account = read.value;
  const state = account ? provisionedState(account.state) : null;

  const askLead = () => {
    if (!account) return;
    askLeadAbout({ label: tx`${account.name} in ${label}`, text: storageBrief(account, label, metrics.value) });
  };

  return (
    <section className={styles.page} aria-label={tx`Storage in ${label}`}>
      <TopRow env={env} here={tx("Storage")} onEnv={(next) => go({ page: "storage", env: next })} />
      <PageHead
        state={state}
        title={account ? tx`Storage: ${account.name}` : tx("Storage")}
        line={
          account
            ? [state && azStateWord(state), `${account.kind} · ${account.sku}`].filter(Boolean).join(" · ")
            : undefined
        }
        actions={
          <Button size="small" disabled={!account} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      <ResourcePicker
        resources={accounts}
        picked={name}
        label={tx("Storage account")}
        onPick={(next) => go({ page: "storage", env, name: next })}
      />
      {!name ? (
        <Card title={tx("Storage")}>
          <Nothing>{reading ? tx("Reading Azure…") : tx`No storage account in ${label}.`}</Nothing>
        </Card>
      ) : (
        <ReadState read={read} reading={tx("Reading the storage account…")}>
          {(value) => (
            <>
              <Health read={metrics} />
              <div className={styles.columns}>
                <NameList
                  title={tx("Containers")}
                  names={value.containers}
                  listKey={`storage-containers:${value.id}`}
                  empty={tx("No blob containers.")}
                />
                <NameList
                  title={tx("Queues")}
                  names={value.queues}
                  listKey={`storage-queues:${value.id}`}
                  empty={tx("No queues.")}
                />
                <NameList
                  title={tx("Tables")}
                  names={value.tables}
                  listKey={`storage-tables:${value.id}`}
                  empty={tx("No tables.")}
                />
                <NameList
                  title={tx("File shares")}
                  names={value.shares}
                  listKey={`storage-shares:${value.id}`}
                  empty={tx("No file shares.")}
                />
              </div>
              <Card
                title={tx("Account and access")}
                foot={tx("Names only: no blob, message or row is read, and keys are never shown.")}
              >
                <Facts rows={factsOf(value)} />
              </Card>
            </>
          )}
        </ReadState>
      )}
    </section>
  );
}

const yesNo = (v: boolean | null) => (v === null ? "–" : v ? tx("Allowed") : tx("Not allowed"));

function factsOf(a: AzStorage): (readonly [string, ReactNode] | false | null)[] {
  return [
    [tx("Kind"), a.kind],
    [tx("SKU"), a.sku],
    !!a.accessTier && [tx("Access tier"), a.accessTier],
    [tx("State"), a.state],
    [tx("Region"), a.location],
    [tx("HTTPS only"), a.httpsOnly ? tx("Yes") : tx("No")],
    !!a.minTls && [tx("Lowest TLS"), a.minTls],
    [tx("Anonymous blob access"), yesNo(a.publicBlobAccess)],
    [tx("Access with account keys"), yesNo(a.sharedKeyAccess)],
    !!a.publicNetwork && [tx("Public network"), a.publicNetwork],
    a.hierarchicalNamespace && [tx("Data Lake"), tx("Hierarchical namespace on")],
  ] as const;
}

const timeAt = (series: AzMetricSeries | undefined, i: number) => {
  const at = timeOf(series?.points[i]?.t);
  return at === null ? "" : clock(at);
};

function Health({ read }: { read: Read<AzMetricSeries[]> }) {
  const tx = useTx();
  return (
    <Card title={tx("The last day")} sub={tx("from Azure Monitor, a point every hour")}>
      <ReadState read={read} reading={tx("Reading the metrics…")}>
        {(all) => {
          const capacity = seriesNamed(all, "UsedCapacity");
          const transactions = seriesNamed(all, "Transactions");
          const ingress = seriesNamed(all, "Ingress");
          const egress = seriesNamed(all, "Egress");
          const availability = seriesNamed(all, "Availability");
          if (!capacity && !transactions && !ingress && !egress && !availability)
            return <Nothing>{tx("Azure Monitor has no metrics for this account yet.")}</Nothing>;
          const capacityValues = seriesValues(capacity, "average");
          const transactionValues = seriesValues(transactions, "total");
          const ingressValues = seriesValues(ingress, "total");
          const egressValues = seriesValues(egress, "total");
          const availabilityValues = seriesValues(availability, "average");
          const capacityNow = lastValue(capacityValues);
          const availabilityNow = lastValue(availabilityValues);
          const lowest = availabilityValues.reduce<number | null>(
            (min, v) => (v === null ? min : min === null ? v : Math.min(min, v)),
            null,
          );
          return (
            <div className={styles.kpis}>
              <Kpi
                label={tx("Used capacity")}
                value={capacityNow === null ? "–" : bytes(capacityNow)}
                detail={tx("the last hour Azure counted")}
                points={capacityValues}
                pointText={(i) => `${timeAt(capacity, i)} · ${bytes(capacityValues[i] ?? 0)}`}
              />
              <Kpi
                label={tx("Transactions")}
                value={compact(sumValues(transactionValues))}
                detail={tx("in a day")}
                points={transactionValues}
                zero
                pointText={(i) => {
                  const time = timeAt(transactions, i);
                  const n = compact(transactionValues[i] ?? 0);
                  return tx`${time} · ${n} transactions`;
                }}
              />
              <Kpi
                label={tx("In and out")}
                value={`${bytes(sumValues(ingressValues))} / ${bytes(sumValues(egressValues))}`}
                detail={tx("in a day, in / out")}
                points={egressValues}
                zero
                pointText={(i) => {
                  const time = timeAt(egress, i);
                  const into = bytes(ingressValues[i] ?? 0);
                  const out = bytes(egressValues[i] ?? 0);
                  return tx`${time} · ${into} in, ${out} out`;
                }}
              />
              <Kpi
                label={tx("Availability")}
                value={availabilityNow === null ? "–" : `${availabilityNow.toFixed(2)}%`}
                state={lowest === null ? undefined : levelState(100 - lowest, 0.1, 1)}
                detail={lowest === null ? tx("the last hour") : tx`lowest ${lowest.toFixed(2)}% in a day`}
                points={availabilityValues}
                pointText={(i) => `${timeAt(availability, i)} · ${(availabilityValues[i] ?? 0).toFixed(2)}%`}
              />
            </div>
          );
        }}
      </ReadState>
    </Card>
  );
}

/** The account in a few lines, for the Lead: what it is, its settings and how much it holds. Names stay out. */
function storageBrief(a: AzStorage, envLabel: string, all: AzMetricSeries[] | null): string {
  const lines = [
    tx`Storage account ${a.name} in ${envLabel}: ${a.kind}, ${a.sku}, ${a.state}.`,
    tx`${a.containers.names.length} containers, ${a.queues.names.length} queues, ${a.tables.names.length} tables, ${a.shares.names.length} file shares.`,
  ];
  if (all) {
    const used = lastValue(seriesValues(seriesNamed(all, "UsedCapacity"), "average"));
    const transactions = sumValues(seriesValues(seriesNamed(all, "Transactions"), "total"));
    if (used !== null) lines.push(tx`Used capacity: ${bytes(used)}.`);
    lines.push(tx`Transactions in a day: ${transactions}.`);
  }
  return lines.join("\n");
}
