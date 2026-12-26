/**
 * Alerts: what fires now, by environment, with Acknowledge… and Close…, which ask first; what
 * resolved lately; and every rule across the environments.
 */
import clsx from "clsx";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzAlertRuleKind, AzEnvOverview, AzFiredAlert, AzureConfig } from "@/platform/ipc";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, duration, useNow } from "../../shared/format";
import { askFirst } from "../parts/Confirm";
import { EnvChip, envTone } from "../parts/EnvSwitch";
import { InLink } from "../parts/InLink";
import { Mark, type AzState } from "../parts/Mark";
import { alertAcknowledge, alertClose, type AzPlan } from "../plans";
import { envLabel, firing, refreshWaits, tabTitle, useAzure } from "../store";
import { isoDuration, timeOf } from "./numbers";
import { ReadingNow } from "./ReadState";
import { alertRoute, findResource, kindLabel, resourceName } from "./resourceRoutes";
import { alertsByEnv, ruleRows, type RuleCellState, type RuleRow } from "./waiting";
import sections from "./sections.module.css";
import styles from "./AlertsPage.module.css";

/** How long after a command ran in the terminal the alerts are read again. */
const READ_AGAIN_MS = 15_000;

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
  const names = config?.environments.map((e) => e.name) ?? [];
  const label = (name: string | null) => {
    const env = envOf(config, name);
    return env ? envLabel(env) : (name ?? tx("Outside the environments"));
  };
  if (alerts.value === null)
    return alerts.error ? (
      <section className={styles.page} aria-label={tabTitle("alerts")}>
        <div className={sections.state} role="status">
          <span className={sections.stateError}>{tx`Alerts could not be read: ${alerts.error}`}</span>
          <Button size="small" disabled={alerts.busy} onClick={() => void refreshWaits()}>
            Try Again
          </Button>
        </div>
      </section>
    ) : (
      <section className={styles.page} aria-label={tabTitle("alerts")}>
        <ReadingNow text={tx("Reading the alerts…")} />
      </section>
    );
  const fires = firing(alerts.value);
  const groups = alertsByEnv(fires, names);
  const quiet = alerts.value.fired.filter((a) => !fires.includes(a));
  return (
    <section className={styles.page} aria-label={tabTitle("alerts")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{fires.length ? tx`Firing now: ${fires.length}` : tx("Nothing fires now")}</h1>
          <span className={clsx(sections.sub, fires.length > 0 && sections.subDanger)}>
            {fires.length
              ? groups.map((g) => tx`${label(g.env)}: ${g.alerts.length}`).join(" · ")
              : tx("Every rule is quiet in every environment.")}
          </span>
        </div>
      </header>
      {alerts.error && (
        <p className={sections.stale}>{tx`Shown as last read; reading it again failed: ${alerts.error}`}</p>
      )}
      {groups.map((group) => (
        <FiringGroup
          key={group.env ?? ""}
          env={group.env}
          label={label(group.env)}
          index={group.env === null ? -1 : names.indexOf(group.env)}
          alerts={group.alerts}
        />
      ))}
      <Rules rows={ruleRows(alerts.value.rules, fires, names)} envs={names} label={label} />
      {quiet.length > 0 && <Earlier alerts={quiet} label={label} />}
    </section>
  );
}

/** The alerts that fire in one environment. */
function FiringGroup({
  env,
  label,
  index,
  alerts,
}: {
  env: string | null;
  label: string;
  index: number;
  alerts: readonly AzFiredAlert[];
}) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const prod = !!envOf(config, env)?.prod;
  const ask = () =>
    askLeadAbout({
      label: tx`Alerts in ${label}`,
      text: alerts
        .map((a) => {
          const since = timeOf(a.startedAt);
          const on = resourceName(a.target);
          return since === null
            ? `· ${tx`${a.name} (${a.severity}) on ${on}`}`
            : `· ${tx`${a.name} (${a.severity}) on ${on}, since ${clockOrDay(since)}`}`;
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
          {alerts.length === 1 ? tx("One alert fires") : tx`${alerts.length} alerts fire`}
        </span>
        <span className={sections.panelEnd}>
          <Button size="small" variant="ghost" onClick={ask}>
            Ask the Lead about this
          </Button>
        </span>
      </div>
      <div className={styles.cards}>
        {alerts.map((a) => (
          <AlertCard key={a.id} alert={a} prod={prod} />
        ))}
      </div>
    </section>
  );
}

function AlertCard({ alert: a, prod }: { alert: AzFiredAlert; prod: boolean }) {
  const tx = useTx();
  const now = useNow(30_000);
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const since = timeOf(a.startedAt);
  const acknowledged = a.state.toLowerCase() === "acknowledged";
  const run = async (plan: AzPlan) => {
    if (await askFirst(plan, { prod })) setTimeout(() => void refreshWaits(), READ_AGAIN_MS);
  };
  return (
    <article className={styles.alert} aria-label={a.name}>
      <span className={styles.alertHead}>
        <Mark state={acknowledged ? "watch" : "failing"} iconOnly />
        <b className={styles.alertName}>{a.name}</b>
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
    <span className={styles.alertLine}>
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
}: {
  rows: readonly RuleRow[];
  envs: readonly string[];
  label: (env: string) => string;
}) {
  const tx = useTx();
  return (
    <section className={sections.panel} aria-label={tx("Rules")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Rules")}</h2>
        <span className={sections.panelSub}>{tx("in the resource groups of the environments")}</span>
      </div>
      {rows.length ? (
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
              {rows.map((row) => (
                <tr key={row.name}>
                  <th scope="row">
                    <span className={styles.ruleName}>{row.name}</span>
                    {row.description && <span className={styles.ruleWhat}>{row.description}</span>}
                  </th>
                  <td>{tx(RULE_KINDS[row.kind])}</td>
                  <td>{checksText(row)}</td>
                  <td>{row.severity || "–"}</td>
                  {row.cells.map((cell, i) => (
                    <td key={envs[i]}>
                      {cell ? (
                        <Mark
                          state={CELL[cell.state].state}
                          label={tx(CELL[cell.state].word)}
                          tip={cell.firing > 1 ? tx`${cell.firing} firing` : null}
                          look="quiet"
                        />
                      ) : (
                        <span className={styles.none} role="img" aria-label={tx("No such rule")}>
                          –
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={sections.empty}>{tx("No alert rule in the resource groups of the environments.")}</p>
      )}
    </section>
  );
}

/** "every 5 min, over 1 h". */
function checksText(row: Pick<RuleRow, "frequency" | "window">): string {
  if (row.frequency && row.window) return txNow`every ${isoDuration(row.frequency)}, over ${isoDuration(row.window)}`;
  if (row.frequency) return txNow`every ${isoDuration(row.frequency)}`;
  if (row.window) return txNow`in a ${isoDuration(row.window)} window`;
  return "–";
}

/** Alerts of the last 7 days that resolved or were closed. */
function Earlier({ alerts, label }: { alerts: readonly AzFiredAlert[]; label: (env: string | null) => string }) {
  const tx = useTx();
  const shown = [...alerts].sort((a, b) => (timeOf(b.startedAt) ?? 0) - (timeOf(a.startedAt) ?? 0)).slice(0, 12);
  return (
    <section className={sections.panel} aria-label={tx("Earlier")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Earlier")}</h2>
        <span className={sections.panelSub}>{tx("resolved or closed in the last 7 days")}</span>
      </div>
      <div className={sections.tableScroll}>
        <table className={sections.table}>
          <thead>
            <tr>
              <th scope="col">{tx("Alert")}</th>
              <th scope="col">{tx("Environment")}</th>
              <th scope="col">{tx("Fired")}</th>
              <th scope="col">{tx("Now")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => {
              const at = timeOf(a.startedAt);
              const closed = a.state.toLowerCase() === "closed";
              return (
                <tr key={a.id}>
                  <th scope="row">{a.name}</th>
                  <td>{label(a.environment ?? null)}</td>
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
    </section>
  );
}
