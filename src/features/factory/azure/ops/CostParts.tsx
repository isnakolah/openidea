/**
 * Cost beyond the month's figures: the budgets and how far along each is, what looks idle (and
 * why), and what moved against last month, by resource and by service.
 */
import clsx from "clsx";
import { useRef } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzBudget, AzCostMove, AzCostReport, AzEnvOverview, AzIdle } from "@/platform/ipc";
import { Button } from "@/ui";
import { age, useNow } from "../../shared/format";
import { FILTER_FROM, FilterBox, ShowMore, filtered, useListFilter, usePaged } from "../band/ListTools";
import { InLink } from "../parts/InLink";
import { Mark, azStateWord } from "../parts/Mark";
import { money, percent, timeOf } from "../pages/numbers";
import { ReadState } from "../pages/ReadState";
import { findResource, kindLabel, routeOfResource } from "../pages/resourceRoutes";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel, useAzure, useWantOverview } from "../store";
import { ops } from "./api";
import { budgetShares, budgetState, movesOf } from "./costModel";
import { idleApps, type AppIdleWhy } from "./idle";
import sections from "../pages/sections.module.css";
import styles from "./ops.module.css";

const STEP = 10;

function useEnvLabel(): (env: string | null) => string {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  return (env) => {
    const found = config?.environments.find((e) => e.name === env);
    return found ? envLabel(found) : (env ?? tx("The whole subscription"));
  };
}

/** The budgets on the environments' subscriptions and resource groups: spent and forecast against each. */
export function Budgets({ report }: { report: Pick<AzCostReport, "budgets"> }) {
  const tx = useTx();
  const label = useEnvLabel();
  const [filter, setFilter] = useListFilter("cost.budgets");
  const [count, more] = usePaged(STEP, filter);
  const order = { failing: 0, watch: 1, healthy: 2, notYet: 3, waits: 4, deploying: 5 } as const;
  const all = [...report.budgets].sort(
    (a, b) => order[budgetState(a)] - order[budgetState(b)] || a.name.localeCompare(b.name),
  );
  const shown = filtered(all, filter, (b) => `${b.name} ${b.environment ?? ""} ${b.scope}`);
  return (
    <section className={sections.panel} aria-label={tx("Budgets")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Budgets")}</h2>
        <span className={sections.panelSub}>{tx("on the subscriptions and resource groups of the environments")}</span>
        {all.length >= FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter budgets")} />
          </span>
        )}
      </div>
      {all.length ? (
        <div className={styles.cards}>
          {shown.slice(0, count).map((b) => (
            <BudgetCard key={b.id} budget={b} where={label(b.environment)} />
          ))}
        </div>
      ) : (
        <p className={sections.empty}>{tx("No budget is set, or this sign-in cannot read them.")}</p>
      )}
      <ShowMore left={shown.length - count} step={STEP} onMore={more} />
    </section>
  );
}

function BudgetCard({ budget: b, where }: { budget: AzBudget; where: string }) {
  const tx = useTx();
  const state = budgetState(b);
  const share = budgetShares(b);
  const spent = money(b.currentSpend ?? 0, b.currency);
  const forecast = b.forecastSpend === null ? null : money(b.forecastSpend, b.currency);
  const spentShare = percent(share.spent);
  const thresholds = b.thresholds
    .filter((t) => t.enabled)
    .map((t) => (t.kind.toLowerCase() === "forecasted" ? tx`${t.threshold} % forecast` : `${t.threshold} %`));
  const levels = thresholds.join(", ");
  return (
    <article className={styles.card} aria-label={b.name}>
      <span className={styles.cardHead}>
        <Mark state={state} iconOnly label={azStateWord(state)} />
        <b className={styles.ellipsis} title={b.name}>
          {b.name}
        </b>
        <span className={clsx(styles.listEnd, styles.grow)} />
        <span className={styles.listEnd}>{money(b.amount ?? 0, b.currency)}</span>
      </span>
      <span className={styles.muted} title={b.scope}>
        {where} · {b.timeGrain}
      </span>
      <span
        className={clsx(
          styles.meter,
          state === "watch" && styles.meterWatch,
          state === "failing" && styles.meterFailing,
        )}
        role="img"
        aria-label={tx`${spentShare} spent`}
      >
        {share.forecast !== null && (
          <i className={styles.meterForecast} style={{ width: `${share.forecast * 100}%` }} />
        )}
        <i className={styles.meterSpent} style={{ width: `${share.spent * 100}%` }} />
      </span>
      <span className={styles.muted}>
        {forecast !== null ? tx`${spent} spent · ${forecast} forecast` : tx`${spent} spent`}
      </span>
      {levels && <span className={styles.muted}>{tx`Notifies at ${levels}`}</span>}
    </article>
  );
}

type IdleRow = {
  key: string;
  env: string;
  name: string;
  id: string;
  route: ReturnType<typeof routeOfResource>;
  why: string;
};

function idleWhy(reason: AzIdle["reason"]): string {
  switch (reason.kind) {
    case "unusedPublicIp":
      return txNow("Public IP address attached to nothing");
    case "unattachedDisk":
      return txNow`Disk of ${reason.sizeGb} GB attached to no machine`;
    case "emptyPlan":
      return txNow("App Service plan with no app on it");
  }
}

function appWhy(why: AppIdleWhy): string {
  switch (why.kind) {
    case "stopped":
      switch (why.status.trim().toLowerCase()) {
        case "suspended":
          return txNow("The app is suspended");
        case "deactivated":
          return txNow("The app is deactivated");
        default:
          return txNow("The app is stopped");
      }
    case "noReplicas":
      return txNow("No replica runs");
    case "noRequests":
      return txNow("Answered no request in 7 days");
  }
}

/** What looks idle, each with why; of one environment when the page shows one. */
export function Idle({ env }: { env: string | null }) {
  const tx = useTx();
  const label = useEnvLabel();
  const refresh = useRef(false);
  const reading = useAzureRead("cost.idle", () => {
    const again = refresh.current;
    refresh.current = false;
    return ops.idle(again);
  });
  useWantOverview("cost-idle");
  const overview = useAzure((s) => s.overview.value?.environments ?? null);
  const [filter, setFilter] = useListFilter("cost.idle");
  const [count, more] = usePaged(STEP, `${filter}\n${env ?? ""}`);
  const rows = reading.value ? idleRows(reading.value.findings, reading.value.requests, overview ?? []) : [];
  const mine = rows.filter((r) => env === null || r.env === env);
  const shown = filtered(mine, filter, (r) => `${r.name} ${r.env} ${r.why}`);
  const readAgain = () => {
    refresh.current = true;
    reading.retry();
  };
  const now = useNow(60_000);
  const fetched = timeOf(reading.value?.fetchedAt);
  const ago = fetched === null ? null : age(now - fetched);
  return (
    <section className={sections.panel} aria-label={tx("Idle")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Looks idle")}</h2>
        <span className={sections.panelSub}>
          {mine.length
            ? tx`${mine.length} resources that cost and seem to do nothing`
            : tx("what costs and seems to do nothing")}
          {ago !== null && <> · {tx`read ${ago} ago`}</>}
        </span>
        <span className={sections.panelEnd}>
          {mine.length >= FILTER_FROM && (
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter idle resources")} />
          )}
          <Button size="small" variant="ghost" icon="refresh" disabled={reading.busy} onClick={readAgain}>
            Read Again
          </Button>
        </span>
      </div>
      <ReadState reading={reading} retry={readAgain}>
        {(v) => (
          <>
            {[...v.errors, ...v.requests.flatMap((r) => (r.error ? [`${label(r.environment)}: ${r.error}`] : []))].map(
              (e) => (
                <p key={e} className={sections.stale}>
                  {e}
                </p>
              ),
            )}
            {mine.length ? (
              <div className={sections.rows}>
                {shown.slice(0, count).map((r) => (
                  <div key={r.key} className={sections.row}>
                    <span className={sections.rowMark}>
                      <Mark state="watch" iconOnly tip={null} label="" />
                    </span>
                    <span className={sections.rowText}>
                      <span className={sections.rowTitle} title={r.id}>
                        {r.route ? <InLink to={r.route}>{r.name}</InLink> : r.name}
                      </span>
                      <span className={sections.rowDetail} title={r.why}>
                        {r.why}
                      </span>
                    </span>
                    <span className={sections.rowEnd}>{label(r.env)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className={sections.empty}>{tx("Nothing looks idle.")}</p>
            )}
            <ShowMore left={shown.length - count} step={STEP} onMore={more} />
            <p className={sections.foot}>
              {tx("Each is a hint to look at, not a verdict: check before removing anything.")}
            </p>
          </>
        )}
      </ReadState>
    </section>
  );
}

function idleRows(
  findings: readonly AzIdle[],
  requests: Parameters<typeof idleApps>[1],
  overview: readonly AzEnvOverview[],
): IdleRow[] {
  const apps = idleApps(overview, requests).map((a): IdleRow => ({
    key: a.app.id,
    env: a.env,
    name: a.app.name,
    id: a.app.id,
    route: routeOfResource(a.env, { kind: "containerApp", name: a.app.name }),
    why: appWhy(a.why),
  }));
  const others = findings.map((f): IdleRow => ({
    key: f.id,
    env: f.environment,
    name: f.name,
    id: f.id,
    route: null,
    why: idleWhy(f.reason),
  }));
  return [...apps, ...others];
}

/** What moved against the same days of last month, by resource and by service. */
export function WhatMoved({ report }: { report: Pick<AzCostReport, "moved" | "currency"> }) {
  const tx = useTx();
  const resources = movesOf(report.moved, "resource");
  const services = movesOf(report.moved, "service");
  const none = !report.moved.length;
  return (
    <section className={sections.panel} aria-label={tx("What moved")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("What moved")}</h2>
        <span className={sections.panelSub}>{tx("against the same days of last month")}</span>
      </div>
      {none ? (
        <p className={sections.empty}>{tx("Nothing moved by more than a tenth.")}</p>
      ) : (
        <div className={styles.columns}>
          <Moves title={tx("By resource")} moves={resources} currency={report.currency} />
          <Moves title={tx("By service")} moves={services} currency={report.currency} />
        </div>
      )}
    </section>
  );
}

function Moves({
  title,
  moves,
  currency,
}: {
  title: string;
  moves: { up: AzCostMove[]; down: AzCostMove[] };
  currency: string;
}) {
  const tx = useTx();
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const list = [...moves.up, ...moves.down];
  return (
    <div className={styles.block}>
      <h3 className={styles.blockTitle}>{title}</h3>
      {list.length ? (
        <ul className={styles.list}>
          {list.map((m) => {
            const found = m.dimension === "resource" && envs ? findResource(envs, m.id || m.name) : null;
            const to = found ? routeOfResource(found.env, found.resource) : null;
            const delta = m.delta ?? 0;
            const prior = m.before ?? 0;
            const change = prior > 0 ? delta / prior : null;
            const sign = delta > 0 ? "+" : "−";
            const before = money(prior, currency);
            const after = money(m.now ?? 0, currency);
            return (
              <li key={`${m.dimension}-${m.id || m.name}`} className={styles.listItem}>
                <span className={styles.listMain} title={m.id || m.name}>
                  {to ? <InLink to={to}>{m.name}</InLink> : m.name}
                  {m.dimension === "resource" && (
                    <span className={styles.muted}> · {kindLabel(found?.resource.kind ?? m.kind)}</span>
                  )}
                </span>
                <span
                  className={clsx(styles.listEnd, delta > 0 ? styles.up : styles.down)}
                  title={tx`${before} then, ${after} now`}
                >
                  {sign}
                  {money(Math.abs(delta), currency)}
                  {change !== null && ` (${sign}${percent(Math.abs(change))})`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className={styles.muted}>{tx("Nothing moved.")}</span>
      )}
    </div>
  );
}
