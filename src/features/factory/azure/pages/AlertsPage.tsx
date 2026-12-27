/**
 * Alerts: what fires now, grouped by rule and environment with counts (prod and the worst first),
 * with Silence…, Start an Incident, Acknowledge… and Close…, which ask first; the silences on now;
 * every rule across the environments, each opening at the side; and what resolved lately.
 */
import clsx from "clsx";
import { useCallback, useRef, useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzAlertRuleKind, AzEnvOverview, AzFiredAlert, AzureConfig } from "@/platform/ipc";
import { Button, Icon, Select } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, duration, now as nowMs, useNow } from "../../shared/format";
import { FILTER_FROM, FilterBox, ShowMore, filtered, useListFilter, usePaged } from "../band/ListTools";
import { startIncident } from "../incident/start";
import { askFirst } from "../parts/Confirm";
import { EnvChip, envTone } from "../parts/EnvSwitch";
import { InLink } from "../parts/InLink";
import { Mark, type AzState } from "../parts/Mark";
import { Problem } from "../parts/Problem";
import { alertAcknowledge, alertClose, type AzPlan } from "../plans";
import { envLabel, firing, refreshWaits, tabTitle, useAzure } from "../store";
import {
  byEnv,
  filterGroups,
  firingGroups,
  quietGroups,
  silenceOf,
  silenceTargetOf,
  type FiringGroup,
} from "../ops/alertGroups";
import { ops } from "../ops/api";
import { silence, unsilence } from "../ops/plans";
import { RuleDetail, checksText } from "../ops/RuleDetail";
import { Silences } from "../ops/Silences";
import { timeOf } from "./numbers";
import { ReadingNow } from "./ReadState";
import { alertRoute, findResource, kindLabel, resourceName } from "./resourceRoutes";
import { useAzureRead } from "./useAzureRead";
import { ruleRows, type RuleCellState, type RuleRow } from "./waiting";
import sections from "./sections.module.css";
import opsStyles from "../ops/ops.module.css";
import styles from "./AlertsPage.module.css";

/** How long after a command ran in the terminal the alerts are read again. */
const READ_AGAIN_MS = 15_000;

/** Groups shown per environment before "Show more". */
const GROUP_STEP = 8;
/** Alerts shown in an open group before "Show more". */
const ALERT_STEP = 6;
const RULE_STEP = 25;
const EARLIER_STEP = 10;

/** How long a silence lasts, in minutes. */
const SILENCE_MINUTES = [30, 60, 240, 1440] as const;

/** The choice is kept while the IDE runs. */
let lastMinutes = 60;

const RULE_KINDS: Readonly<Record<AzAlertRuleKind, string>> = {
  metric: "Metric",
  log: "Log search",
  activity: "Activity log",
};

const CELL: Readonly<Record<RuleCellState, { state: AzState; word: string }>> = {
  firing: { state: "failing", word: "Firing" },
  quiet: { state: "healthy", word: "Quiet" },
  off: { state: "notYet", word: "Off" },
};

const envOf = (config: AzureConfig | null | undefined, name: string | null) =>
  name === null ? undefined : config?.environments.find((e) => e.name === name);

export function AlertsPage() {
  const tx = useTx();
  const alerts = useAzure((s) => s.alerts);
  const config = useAzure((s) => s.config);
  const now = useNow(30_000);
  const silences = useAzureRead("alerts.silences", () => ops.silences(), 60_000);
  const [minutes, setMinutesState] = useState(lastMinutes);
  const setMinutes = (m: number) => {
    lastMinutes = m;
    setMinutesState(m);
  };
  const [openRule, setOpenRule] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openRuleFrom = (id: string) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpenRule(id);
  };
  const closeRule = useCallback(() => {
    setOpenRule(null);
    const back = opener.current;
    if (back?.isConnected) back.focus();
  }, []);
  const [filter, setFilter] = useListFilter("alerts.firing");
  const names = config?.environments.map((e) => e.name) ?? [];
  const label = (name: string | null) => {
    const env = envOf(config, name);
    return env ? envLabel(env) : (name ?? tx("Outside the environments"));
  };
  if (alerts.value === null)
    return alerts.error ? (
      <section className={styles.page} aria-label={tabTitle("alerts")}>
        <Problem error={alerts.error} onRetry={() => void refreshWaits()} busy={alerts.busy} />
      </section>
    ) : (
      <section className={styles.page} aria-label={tabTitle("alerts")}>
        <ReadingNow text={tx("Reading the alerts…")} />
      </section>
    );
  const fires = firing(alerts.value);
  const groups = firingGroups(fires, alerts.value.rules, config?.environments ?? []);
  const shown = filterGroups(groups, filter);
  // Prod first, then the config's order.
  const envOrder = [...names].sort((a, b) => Number(!!envOf(config, b)?.prod) - Number(!!envOf(config, a)?.prod));
  const byEnvironment = byEnv(shown, envOrder);
  const quiet = alerts.value.fired.filter((a) => !fires.includes(a));
  const silenced = silences.value?.rules ?? [];
  const afterRun = () => {
    setTimeout(() => {
      void refreshWaits();
      silences.retry();
    }, READ_AGAIN_MS);
  };
  const perEnv = byEnv(groups, names);
  const main = (
    <>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{fires.length ? tx`Firing now: ${fires.length}` : tx("Nothing fires now")}</h1>
          <span className={clsx(sections.sub, fires.length > 0 && sections.subDanger)}>
            {fires.length
              ? perEnv.map((g) => tx`${label(g.env)}: ${g.groups.reduce((n, x) => n + x.alerts.length, 0)}`).join(" · ")
              : tx("Every rule is quiet in every environment.")}
          </span>
        </div>
      </header>
      {alerts.error && (
        <p className={sections.stale}>{tx`Shown as last read; reading it again failed: ${alerts.error}`}</p>
      )}
      {fires.length > 0 && (
        <div className={opsStyles.toolbar}>
          {fires.length >= FILTER_FROM && (
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter by rule, environment or resource")} />
          )}
          <span className={opsStyles.grow} />
          <span className={opsStyles.muted}>{tx("Silence for")}</span>
          <Select
            value={String(minutes)}
            options={SILENCE_MINUTES.map((m) => ({ value: String(m), label: duration(m * 60_000) }))}
            onChange={(v) => setMinutes(Number(v))}
            aria-label={tx("How long a silence lasts")}
          />
        </div>
      )}
      {filter && !shown.length && fires.length > 0 && (
        <p className={sections.empty}>{tx`No firing alert matches “${filter}”.`}</p>
      )}
      {byEnvironment.map((e) => (
        <FiringEnv
          key={e.env ?? ""}
          env={e.env}
          label={label(e.env)}
          index={e.env === null ? -1 : names.indexOf(e.env)}
          groups={e.groups}
          minutes={minutes}
          now={now}
          silences={silenced}
          filter={filter}
          onRule={openRuleFrom}
          afterRun={afterRun}
        />
      ))}
      <Silences reading={silences} now={now} onChanged={afterRun} />
      <Rules rows={ruleRows(alerts.value.rules, fires, names)} envs={names} label={label} onRule={openRuleFrom} />
      {quiet.length > 0 && <Earlier alerts={quiet} label={label} />}
    </>
  );
  return (
    <section className={styles.page} aria-label={tabTitle("alerts")}>
      {openRule ? (
        <div className={opsStyles.split}>
          <div className={opsStyles.splitMain}>{main}</div>
          <RuleDetail key={openRule} ruleId={openRule} minutes={minutes} onClose={closeRule} />
        </div>
      ) : (
        main
      )}
    </section>
  );
}

/** The alert groups that fire in one environment. */
function FiringEnv({
  env,
  label,
  index,
  groups,
  minutes,
  now,
  silences,
  filter,
  onRule,
  afterRun,
}: {
  env: string | null;
  label: string;
  index: number;
  groups: readonly FiringGroup[];
  minutes: number;
  now: number;
  silences: Parameters<typeof silenceOf>[0];
  filter: string;
  onRule: (id: string) => void;
  afterRun: () => void;
}) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const envConfig = envOf(config, env);
  const prod = !!envConfig?.prod;
  const [count, more] = usePaged(GROUP_STEP, filter);
  const total = groups.reduce((n, g) => n + g.alerts.length, 0);
  const loud = groups.filter((g) => !silenceOf(silences, g, now));
  const loudCount = loud.reduce((n, g) => n + g.alerts.length, 0);
  const lasts = duration(minutes * 60_000);
  const target = config
    ? silenceTargetOf(loud, envConfig, config.subscription, txNow`${loud.length} alert rules in ${label}`)
    : null;
  const silenceAll = async () => {
    if (!target) return;
    if (await askFirst(silence(target, nowMs(), minutes), { prod })) afterRun();
  };
  const ask = () =>
    askLeadAbout({
      label: tx`Alerts in ${label}`,
      text: groups
        .map((g) => {
          const on = g.targets.slice(0, 3).map(resourceName).join(", ");
          return g.since === null
            ? `· ${tx`${g.rule} (${g.severity}) ×${g.alerts.length} on ${on}`}`
            : `· ${tx`${g.rule} (${g.severity}) ×${g.alerts.length} on ${on}, since ${clockOrDay(g.since)}`}`;
        })
        .join("\n"),
    });
  return (
    <section className={sections.panel} aria-label={tx`Firing in ${label}`}>
      <div className={sections.panelHead}>
        {env !== null ? (
          <EnvChip label={label} tone={index < 0 ? "middle" : envTone(index, prod)} />
        ) : (
          <h2 className={sections.panelTitle}>{label}</h2>
        )}
        <span className={sections.panelSub}>
          {total === 1
            ? tx("One alert fires")
            : groups.length === 1
              ? tx`${total} alerts fire`
              : tx`${total} alerts fire, from ${groups.length} rules`}
        </span>
        <span className={sections.panelEnd}>
          {loudCount > 0 && (
            <Button size="small" disabled={!target} onClick={() => void silenceAll()}>
              {tx`Silence all ${loudCount} for ${lasts}…`}
            </Button>
          )}
          <Button size="small" variant="ghost" onClick={ask}>
            Ask the Lead about this
          </Button>
        </span>
      </div>
      <div>
        {groups.slice(0, count).map((g) => (
          <Group
            key={g.key}
            group={g}
            label={label}
            prod={prod}
            minutes={minutes}
            now={now}
            silences={silences}
            onRule={onRule}
            afterRun={afterRun}
          />
        ))}
      </div>
      <ShowMore left={groups.length - count} step={GROUP_STEP} onMore={more} />
    </section>
  );
}

/** One rule's alerts in one environment: a row that opens to the alerts. */
function Group({
  group: g,
  label,
  prod,
  minutes,
  now,
  silences,
  onRule,
  afterRun,
}: {
  group: FiringGroup;
  label: string;
  prod: boolean;
  minutes: number;
  now: number;
  silences: Parameters<typeof silenceOf>[0];
  onRule: (id: string) => void;
  afterRun: () => void;
}) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const [open, setOpen] = useState(false);
  const [count, more] = usePaged(ALERT_STEP, g.key);
  const silencedBy = silenceOf(silences, g, now);
  const end = silencedBy ? timeOf(silencedBy.endsAt) : null;
  const target = config
    ? silenceTargetOf([g], envOf(config, g.env), config.subscription, txNow`${g.rule} in ${label}`)
    : null;
  const run = async (plan: AzPlan) => {
    if (await askFirst(plan, { prod })) afterRun();
  };
  const started = g.since === null ? null : clockOrDay(g.since);
  const lasting = g.since === null ? "" : duration(now - g.since);
  const targets =
    g.targets.length > 2
      ? tx`${g.targets.slice(0, 2).map(resourceName).join(", ")} and ${g.targets.length - 2} more`
      : g.targets.map(resourceName).join(", ");
  const meta = [
    g.severity,
    targets,
    g.since !== null ? tx`since ${started}, ${lasting}` : "",
    g.acknowledged ? tx`${g.acknowledged} acknowledged` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={opsStyles.group}>
      <div className={opsStyles.groupHead}>
        <button
          type="button"
          className={opsStyles.disclose}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          title={g.rule}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
          <Mark
            state={silencedBy ? "watch" : g.acknowledged === g.alerts.length ? "watch" : "failing"}
            iconOnly
            tip={null}
          />
          <span className={opsStyles.groupName}>{g.rule}</span>
          <span className={clsx(opsStyles.count, silencedBy && opsStyles.countQuiet)}>{g.alerts.length}</span>
          <span className={opsStyles.groupMeta} title={meta}>
            {meta}
          </span>
        </button>
        <span className={opsStyles.actions}>
          {silencedBy ? (
            <>
              <span className={opsStyles.muted}>
                {end !== null ? tx`Silenced until ${clockOrDay(end)}` : tx("Silenced")}
              </span>
              <Button size="small" onClick={() => void run(unsilence(silencedBy))}>
                Remove the Silence…
              </Button>
            </>
          ) : (
            <Button
              size="small"
              disabled={!target}
              title={target ? undefined : tx("Only alerts of an environment can be silenced here")}
              onClick={() => target && void run(silence(target, nowMs(), minutes))}
            >
              Silence…
            </Button>
          )}
          {g.env !== null && (
            <Button
              size="small"
              variant="ghost"
              onClick={() =>
                void startIncident({ title: g.rule, env: g.env!, alertId: g.alerts[0]?.id, severity: g.severity })
              }
            >
              Start an Incident
            </Button>
          )}
          {g.ruleIds[0] && (
            <Button size="small" variant="ghost" onClick={() => onRule(g.ruleIds[0]!)}>
              Open the Rule
            </Button>
          )}
        </span>
      </div>
      {open && (
        <div className={opsStyles.groupBody}>
          <div className={styles.cards}>
            {g.alerts.slice(0, count).map((a) => (
              <AlertCard key={a.id} alert={a} prod={prod} afterRun={afterRun} />
            ))}
          </div>
          <ShowMore left={g.alerts.length - count} step={ALERT_STEP} onMore={more} />
        </div>
      )}
    </div>
  );
}

function AlertCard({ alert: a, prod, afterRun }: { alert: AzFiredAlert; prod: boolean; afterRun: () => void }) {
  const tx = useTx();
  const now = useNow(30_000);
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const since = timeOf(a.startedAt);
  const acknowledged = a.state.toLowerCase() === "acknowledged";
  const run = async (plan: AzPlan) => {
    if (await askFirst(plan, { prod })) afterRun();
  };
  return (
    <article className={styles.alert} aria-label={a.name}>
      <span className={styles.alertHead}>
        <Mark state={acknowledged ? "watch" : "failing"} iconOnly />
        <b className={styles.alertName} title={a.name}>
          {a.name}
        </b>
        <span className={styles.severity}>{a.severity}</span>
      </span>
      <Target alert={a} envs={envs ?? []} />
      {since !== null && (
        <span className={styles.alertLine}>
          {tx`Since ${clockOrDay(since)} · ${duration(now - since)}`}
          {acknowledged && <> · {tx("Acknowledged")}</>}
        </span>
      )}
      {a.description && <span className={styles.alertDescription}>{a.description}</span>}
      <span className={styles.actions}>
        {!acknowledged && (
          <Button size="small" onClick={() => void run(alertAcknowledge(a))}>
            Acknowledge…
          </Button>
        )}
        <Button size="small" onClick={() => void run(alertClose(a))}>
          Close…
        </Button>
      </span>
    </article>
  );
}

/** What the alert fired on: a link to its page when the view has one. */
function Target({ alert: a, envs }: { alert: AzFiredAlert; envs: readonly AzEnvOverview[] }) {
  const route = alertRoute(a, envs);
  const found = findResource(envs, a.target, a.environment);
  const kind = found ? kindLabel(found.resource.kind) : (a.targetType.split("/").at(-1) ?? a.targetType);
  const name = resourceName(a.target);
  return (
    <span className={styles.alertLine} title={a.target}>
      {route ? <InLink to={route}>{name}</InLink> : <span className={styles.plain}>{name}</span>}
      {kind && <> · {kind}</>}
    </span>
  );
}

/** Every rule, one row per name and a cell per environment: firing, quiet or off. */
function Rules({
  rows,
  envs,
  label,
  onRule,
}: {
  rows: readonly RuleRow[];
  envs: readonly string[];
  label: (env: string) => string;
  onRule: (id: string) => void;
}) {
  const tx = useTx();
  const [filter, setFilter] = useListFilter("alerts.rules");
  const shown = filtered(
    rows,
    filter,
    (r) =>
      `${r.name} ${r.cells.map((c) => c?.rule.name ?? "").join(" ")} ${r.description ?? ""} ${r.severity} ${r.kind}`,
  );
  const [count, more] = usePaged(RULE_STEP, filter);
  return (
    <section className={sections.panel} aria-label={tx("Rules")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Rules")}</h2>
        <span className={sections.panelSub}>{tx("in the resource groups of the environments")}</span>
        {rows.length >= FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter rules")} />
          </span>
        )}
      </div>
      {shown.length ? (
        <div className={sections.tableScroll}>
          <table className={sections.table}>
            <thead>
              <tr>
                <th scope="col">{tx("Rule")}</th>
                <th scope="col">{tx("Kind")}</th>
                <th scope="col">{tx("Checks")}</th>
                <th scope="col">{tx("Severity")}</th>
                {envs.map((env) => (
                  <th key={env} scope="col">
                    {label(env)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, count).map((row) => {
                const first = row.cells.find((c) => c !== null)?.rule ?? row.elsewhere[0];
                return (
                  <tr key={row.name}>
                    <th scope="row" className={sections.fill}>
                      {first ? (
                        <button
                          type="button"
                          className={clsx(opsStyles.linkButton, styles.ruleName, sections.clip)}
                          onClick={() => onRule(first.id)}
                          title={tx`Open ${row.name}`}
                        >
                          {row.name}
                        </button>
                      ) : (
                        <span className={clsx(styles.ruleName, sections.clip)}>{row.name}</span>
                      )}
                      {row.description && (
                        <span className={clsx(styles.ruleWhat, sections.clip)} title={row.description}>
                          {row.description}
                        </span>
                      )}
                    </th>
                    <td>{tx(RULE_KINDS[row.kind])}</td>
                    <td>{checksText(row)}</td>
                    <td>{row.severity || "–"}</td>
                    {row.cells.map((cell, i) => {
                      const where = label(envs[i]!);
                      const word = cell ? tx(CELL[cell.state].word) : "";
                      return (
                        <td key={envs[i]}>
                          {cell ? (
                            <button
                              type="button"
                              className={opsStyles.linkButton}
                              onClick={() => onRule(cell.rule.id)}
                              aria-label={tx`${row.name} in ${where}: ${word}`}
                            >
                              <Mark
                                state={CELL[cell.state].state}
                                label={tx(CELL[cell.state].word)}
                                tip={cell.firing > 1 ? tx`${cell.firing} firing` : null}
                                look="quiet"
                              />
                            </button>
                          ) : (
                            <span className={styles.none} role="img" aria-label={tx("No such rule")}>
                              –
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={sections.empty}>
          {rows.length
            ? tx`No rule matches “${filter}”.`
            : tx("No alert rule in the resource groups of the environments.")}
        </p>
      )}
      <ShowMore left={shown.length - count} step={RULE_STEP} onMore={more} />
    </section>
  );
}

/** Alerts of the last 7 days that resolved or were closed, by rule and environment. */
function Earlier({ alerts, label }: { alerts: readonly AzFiredAlert[]; label: (env: string | null) => string }) {
  const tx = useTx();
  const groups = quietGroups(alerts);
  const resolved = alerts.length;
  const ruleCount = groups.length;
  const [count, more] = usePaged(EARLIER_STEP, "");
  return (
    <section className={sections.panel} aria-label={tx("Earlier")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Earlier")}</h2>
        <span className={sections.panelSub}>
          {tx`${resolved} resolved or closed in the last 7 days, from ${ruleCount} rules`}
        </span>
      </div>
      <div className={sections.tableScroll}>
        <table className={sections.table}>
          <thead>
            <tr>
              <th scope="col">{tx("Alert")}</th>
              <th scope="col">{tx("Environment")}</th>
              <th scope="col">{tx("Times")}</th>
              <th scope="col">{tx("Last fired")}</th>
              <th scope="col">{tx("Now")}</th>
            </tr>
          </thead>
          <tbody>
            {groups.slice(0, count).map((g) => {
              const at = timeOf(g.last.startedAt);
              const closed = g.last.state.toLowerCase() === "closed";
              return (
                <tr key={g.key}>
                  <th scope="row" className={sections.fill}>
                    <span className={sections.clip} title={g.rule}>
                      {g.rule}
                    </span>
                  </th>
                  <td>{label(g.env)}</td>
                  <td className={sections.number}>{g.count}</td>
                  <td>{at === null ? "–" : clockOrDay(at)}</td>
                  <td>
                    <Mark
                      state={closed ? "notYet" : "healthy"}
                      label={closed ? tx("Closed") : tx("Resolved")}
                      tip={null}
                      look="quiet"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ShowMore left={groups.length - count} step={EARLIER_STEP} onMore={more} />
    </section>
  );
}
