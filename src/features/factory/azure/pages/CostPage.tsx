/**
 * Cost: the month so far and its forecast, what each day cost, and what costs the most, by service
 * and by resource. Of all environments or of one. Read only.
 */
import clsx from "clsx";
import { useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzCost } from "@/platform/ipc";
import { Button, SegmentedControl } from "@/ui";
import { day, useNow } from "../../shared/format";
import { azure } from "../api";
import { InLink } from "../parts/InLink";
import { Kpi } from "../parts/Kpi";
import { envLabel, tabTitle, useAzure } from "../store";
import { costChart, costShares, dayMs, isoDay, type CostShare } from "./costBars";
import { money, percent } from "./numbers";
import { ReadState } from "./ReadState";
import { findResource, kindLabel, resourceName, routeOfResource } from "./resourceRoutes";
import { useAzureRead } from "./useAzureRead";
import sections from "./sections.module.css";
import styles from "./CostPage.module.css";

/** Cost Management is slow and counted: read again every quarter of an hour at most. */
const COST_EVERY_MS = 15 * 60_000;

/** A list shows this many before Show All. */
const SHORT_LIST = 10;

/** The value of the filter for every environment at once. */
const ALL = "";

const dayText = (date: string) => {
  const ms = dayMs(date);
  return ms === null ? date : day(ms);
};

export function CostPage() {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const [env, setEnv] = useState(ALL);
  const cost = useAzureRead(`cost ${env}`, () => azure.cost(env === ALL ? null : env), COST_EVERY_MS);
  const envs = config?.environments ?? [];
  const options = [
    { value: ALL, label: tx("All environments") },
    ...envs.map((e) => ({ value: e.name, label: envLabel(e) })),
  ];
  return (
    <section className={styles.page} aria-label={tabTitle("cost")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{tx("What it costs, and where it moves")}</h1>
          <span className={sections.sub}>
            {cost.value ? summary(cost.value) : tx("Actual cost of this month, from Cost Management")}
          </span>
        </div>
        {envs.length > 1 && (
          <SegmentedControl aria-label="Environment" value={env} options={options} onChange={setEnv} />
        )}
      </header>
      <ReadState reading={cost} retry={cost.retry}>
        {(c) => (
          <>
            <Figures cost={c} />
            <Daily cost={c} />
            <div className={styles.lists}>
              <ByService cost={c} />
              <ByResource cost={c} />
            </div>
            <p className={sections.foot}>
              {tx(
                "From Cost Management: actual cost of this month, by day. Today is not over, and Azure books some cost a day or two late.",
              )}
            </p>
          </>
        )}
      </ReadState>
    </section>
  );
}

/** "$3,912 so far this month · forecast $4,480". */
function summary(c: AzCost): string {
  const so = money(c.monthToDate, c.currency);
  return c.forecast !== null
    ? txNow`${so} so far this month · forecast ${money(c.forecast, c.currency)}`
    : txNow`${so} so far this month`;
}

/** The month in a few numbers. */
function Figures({ cost: c }: { cost: AzCost }) {
  const tx = useTx();
  const now = useNow(3_600_000);
  const chart = costChart(c.daily, isoDay(now));
  const complete = c.daily.filter((p) => p.date.slice(0, 10) !== isoDay(now));
  const last = complete.at(-1);
  return (
    <section className={styles.figures} aria-label={tx("This month")}>
      <Kpi
        label={tx("Month to date")}
        value={money(c.monthToDate, c.currency)}
        detail={c.daily.length === 1 ? tx("1 day so far") : tx`${c.daily.length} days so far`}
      />
      <Kpi
        label={tx("Forecast")}
        value={c.forecast !== null ? money(c.forecast, c.currency) : "–"}
        detail={c.forecast !== null ? tx("the whole month, at the daily average") : tx("Not enough days yet")}
      />
      <Kpi
        label={tx("Daily average")}
        value={chart.average !== null ? money(chart.average, c.currency) : "–"}
        detail={complete.length === 1 ? tx("of 1 complete day") : tx`of ${complete.length} complete days`}
      />
      <Kpi
        label={tx("Last complete day")}
        value={last ? money(last.amount, c.currency) : "–"}
        detail={last ? dayText(last.date) : tx("None yet")}
      />
    </section>
  );
}

/** One bar per day on one axis from 0, today striped; a tooltip on each, and the same as a table. */
function Daily({ cost: c }: { cost: AzCost }) {
  const tx = useTx();
  const now = useNow(3_600_000);
  const [table, setTable] = useState(false);
  const chart = costChart(c.daily, isoDay(now));
  const { bars, ticks, top, average } = chart;
  const at = (value: number) => `${top > 0 ? (value / top) * 100 : 0}%`;
  const columns = { gridTemplateColumns: `repeat(${Math.max(1, bars.length)}, minmax(0, 1fr))` };
  const note = (amount: number, partial: boolean) =>
    partial
      ? tx("Today so far, not over yet")
      : average === null
        ? ""
        : amount > average
          ? tx("Above the daily average")
          : tx("At or under the daily average");
  return (
    <section className={sections.panel} aria-label={tx("Daily cost")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Daily cost")}</h2>
        <span className={sections.panelSub}>{tx("this month")}</span>
        {bars.length > 0 && (
          <span className={sections.panelEnd}>
            <Button size="small" aria-pressed={table} onClick={() => setTable(!table)}>
              {table ? "Show as Chart" : "Show as Table"}
            </Button>
          </span>
        )}
      </div>
      {!bars.length ? (
        <p className={sections.empty}>{tx("No cost booked this month yet.")}</p>
      ) : table ? (
        <div className={styles.tableBox}>
          <table className={sections.table} aria-label={tx("Daily cost")}>
            <thead>
              <tr>
                <th scope="col">{tx("Day")}</th>
                <th scope="col" className={sections.number}>
                  {tx("Cost")}
                </th>
                <th scope="col">{tx("Note")}</th>
              </tr>
            </thead>
            <tbody>
              {bars.map((b) => (
                <tr key={b.date}>
                  <th scope="row">{dayText(b.date)}</th>
                  <td className={sections.number}>{money(b.amount, c.currency)}</td>
                  <td className={styles.tableNote}>{note(b.amount, b.partial)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.chart}>
          <div className={styles.yAxis} aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className={styles.tick} style={{ bottom: at(t) }}>
                {money(t, c.currency)}
              </span>
            ))}
          </div>
          <div className={styles.plot}>
            {ticks.map((t) => (
              <i key={t} className={styles.gridLine} style={{ bottom: at(t) }} />
            ))}
            <div className={styles.columns} role="group" aria-label={tx("One bar per day")} style={columns}>
              {bars.map((b, i) => {
                const amount = money(b.amount, c.currency);
                const date = dayText(b.date);
                return (
                  <button
                    key={b.date}
                    type="button"
                    className={styles.column}
                    aria-label={b.partial ? tx`${date}: ${amount}, so far` : tx`${date}: ${amount}`}
                  >
                    <span
                      className={clsx(styles.bar, b.partial && styles.partial)}
                      style={{ height: `${b.height * 100}%` }}
                    />
                    <span
                      className={clsx(styles.tip, i > bars.length * 0.6 ? styles.tipEnd : styles.tipStart)}
                      aria-hidden="true"
                    >
                      <b>
                        {date} · {amount}
                      </b>
                      <em>{note(b.amount, b.partial)}</em>
                    </span>
                  </button>
                );
              })}
            </div>
            {average !== null && (
              <>
                <i className={styles.average} style={{ bottom: at(average) }} />
                <span className={styles.averageLabel} style={{ bottom: at(average) }}>
                  {tx`Average ${money(average, c.currency)}`}
                </span>
              </>
            )}
          </div>
          <div className={styles.xAxis} aria-hidden="true" style={columns}>
            {bars.map((b) => (
              <span key={b.date}>{b.labelled ? b.day : ""}</span>
            ))}
          </div>
        </div>
      )}
      <p className={sections.foot}>
        {tx(
          "Bars are what each day cost. The striped bar is today, which is not over. The dashed line is the average of the complete days.",
        )}
      </p>
    </section>
  );
}

/** What each service cost, the most first, with its share of the month. */
function ByService({ cost: c }: { cost: AzCost }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const shares = costShares(c.byService);
  const shown = all ? shares : shares.slice(0, SHORT_LIST);
  return (
    <section className={sections.panel} aria-label={tx("By service")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("By service")}</h2>
        <span className={sections.panelSub}>{tx("so far this month")}</span>
      </div>
      {shares.length ? (
        <ul className={styles.services}>
          {shown.map((s) => (
            <li key={s.id || s.name} className={styles.service}>
              <span className={styles.serviceName}>{s.name}</span>
              <span
                className={styles.serviceTrack}
                role="img"
                aria-label={tx`${s.name}: ${percent(s.share)} of the month`}
              >
                <i style={{ width: `${Math.max(1, s.length * 100)}%` }} />
              </span>
              <span className={styles.serviceAmount}>{money(s.amount, c.currency)}</span>
              <span className={styles.serviceShare}>{percent(s.share)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={sections.empty}>{tx("No cost by service yet.")}</p>
      )}
      {shares.length > SHORT_LIST && <ShowAll all={all} count={shares.length} onToggle={() => setAll(!all)} />}
    </section>
  );
}

/** What each resource cost, the most first; a resource the view has a page for links to it. */
function ByResource({ cost: c }: { cost: AzCost }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const shares = costShares(c.byResource);
  const shown = all ? shares : shares.slice(0, SHORT_LIST);
  return (
    <section className={sections.panel} aria-label={tx("By resource")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("By resource")}</h2>
        <span className={sections.panelSub}>
          {shares.length > SHORT_LIST && !all ? tx`the ${SHORT_LIST} that cost the most` : tx("so far this month")}
        </span>
      </div>
      {shares.length ? (
        <div className={sections.tableScroll}>
          <table className={sections.table} aria-label={tx("Cost by resource")}>
            <thead>
              <tr>
                <th scope="col">{tx("Resource")}</th>
                <th scope="col">{tx("Type")}</th>
                <th scope="col" className={sections.number}>
                  {tx("So far")}
                </th>
                <th scope="col" className={sections.number}>
                  {tx("Share of the month")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <ResourceRow key={s.id || s.name} share={s} currency={c.currency} envs={envs} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={sections.empty}>{tx("No cost by resource yet.")}</p>
      )}
      {shares.length > SHORT_LIST && <ShowAll all={all} count={shares.length} onToggle={() => setAll(!all)} />}
    </section>
  );
}

function ResourceRow({
  share: s,
  currency,
  envs,
}: {
  share: CostShare;
  currency: string;
  envs: Parameters<typeof findResource>[0] | null;
}) {
  const found = envs ? findResource(envs, s.id || s.name) : null;
  const to = found ? routeOfResource(found.env, found.resource) : null;
  const name = s.name || resourceName(s.id);
  return (
    <tr>
      <th scope="row" className={styles.resourceName}>
        {to ? <InLink to={to}>{name}</InLink> : name}
      </th>
      <td>{kindLabel(found?.resource.kind ?? s.kind)}</td>
      <td className={sections.number}>{money(s.amount, currency)}</td>
      <td className={sections.number}>{percent(s.share)}</td>
    </tr>
  );
}

function ShowAll({ all, count, onToggle }: { all: boolean; count: number; onToggle: () => void }) {
  const tx = useTx();
  return (
    <div>
      <Button size="small" variant="ghost" aria-expanded={all} onClick={onToggle}>
        {all ? tx("Show Fewer") : tx`Show All ${count}`}
      </Button>
    </div>
  );
}
