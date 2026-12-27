/**
 * One alert rule at the side of Alerts: what it checks, on what, how often, whom it notifies (by
 * action group name only), when it fired lately; Silence… and "Make like this for another
 * environment…", which ask first.
 */
import { useEffect, useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzAlertRuleDetail, AzScopeRef } from "@/platform/ipc";
import { Button, IconButton, Select } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, duration, now } from "../../shared/format";
import { ShowMore, usePaged } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import { InLink } from "../parts/InLink";
import { Mark } from "../parts/Mark";
import { isoDuration, timeOf } from "../pages/numbers";
import { ReadingNow } from "../pages/ReadState";
import { kindLabel, routeOfResource } from "../pages/resourceRoutes";
import { useAzureRead } from "../pages/useAzureRead";
import { Problem } from "../parts/Problem";
import { envLabel, refreshWaits, useAzure, useWantOverview } from "../store";
import { envScopes } from "./alertGroups";
import { ops } from "./api";
import { copyRule, silence, type RuleCopy } from "./plans";
import { actionGroupIds, mapCopy, type Counterpart } from "./ruleCopy";
import styles from "./ops.module.css";

/** How long after a command ran in the terminal the alerts are read again. */
const READ_AGAIN_MS = 15_000;

const RULE_KINDS: Readonly<Record<string, string>> = {
  metric: "Metric",
  log: "Log search",
  activity: "Activity log",
  smart: "Smart detection",
};

/** "every 5 min, over 1 h". */
export function checksText(rule: { frequency: string | null; window: string | null }): string {
  if (rule.frequency && rule.window)
    return txNow`every ${isoDuration(rule.frequency)}, over ${isoDuration(rule.window)}`;
  if (rule.frequency) return txNow`every ${isoDuration(rule.frequency)}`;
  if (rule.window) return txNow`in a ${isoDuration(rule.window)} window`;
  return "–";
}

export function RuleDetail({
  ruleId,
  minutes,
  onClose,
}: {
  ruleId: string;
  /** How long Silence… silences. */
  minutes: number;
  onClose: () => void;
}) {
  const tx = useTx();
  const reading = useAzureRead(`alert-rule\n${ruleId}`, () => ops.alertRule(ruleId));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rule = reading.value;
  return (
    <aside className={styles.pane} aria-label={rule ? rule.name : tx("Alert rule")}>
      <div className={styles.paneHead}>
        <h2 className={styles.paneTitle}>{rule?.name ?? tx("Alert rule")}</h2>
        <IconButton icon="close" size="small" title={tx("Close")} shortcut="Esc" onClick={onClose} />
      </div>
      {rule ? (
        <RuleBody rule={rule} minutes={minutes} />
      ) : reading.error ? (
        <Problem error={reading.error} onRetry={reading.retry} busy={reading.busy} />
      ) : (
        <ReadingNow text={tx("Reading the rule…")} />
      )}
    </aside>
  );
}

function RuleBody({ rule, minutes }: { rule: AzAlertRuleDetail; minutes: number }) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const env = config?.environments.find((e) => e.name === rule.environment);
  const prod = !!env?.prod;
  const [firings, moreFirings] = usePaged(8, rule.id);
  const lasts = duration(minutes * 60_000);
  const silenceRule = async () => {
    if (!env || !config) return;
    const plan = silence(
      {
        scopes: envScopes(env, config.subscription),
        ruleIds: [rule.id],
        ruleNames: [],
        resourceGroup: env.resourceGroups[0]!,
        subscription: env.subscription || config.subscription,
        label: txNow`${rule.name} in ${envLabel(env)}`,
      },
      now(),
      minutes,
    );
    if (await askFirst(plan, { prod })) setTimeout(() => void refreshWaits(), READ_AGAIN_MS);
  };
  const ask = () =>
    askLeadAbout({
      label: tx`Alert rule ${rule.name}`,
      text: [
        tx`${rule.name} (${rule.severity}), ${tx(RULE_KINDS[rule.kind] ?? rule.kind)}`,
        ...rule.condition,
        rule.query ?? "",
        checksText(rule),
        tx`Fired ${rule.fired30d} times in 30 days`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  return (
    <>
      <span className={styles.paneSub}>
        <Mark state={rule.enabled ? "healthy" : "notYet"} label={rule.enabled ? tx("On") : tx("Off")} look="quiet" /> ·{" "}
        {rule.severity} · {tx(RULE_KINDS[rule.kind] ?? rule.kind)}
        {env && <> · {envLabel(env)}</>}
      </span>
      {rule.description && <p className={styles.muted}>{rule.description}</p>}
      <section className={styles.block} aria-label={tx("Condition")}>
        <h3 className={styles.blockTitle}>{tx("Condition")}</h3>
        {rule.condition.length > 0 ? (
          <ul className={styles.list}>
            {rule.condition.map((c) => (
              <li key={c} className={styles.listItem}>
                <span className={styles.listMain} title={c}>
                  {c}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className={styles.muted}>{tx("Not given")}</span>
        )}
        {rule.query && <pre className={styles.query}>{rule.query}</pre>}
      </section>
      <dl className={styles.facts}>
        <dt>{tx("Checks")}</dt>
        <dd>{checksText(rule)}</dd>
        {rule.autoMitigate !== null && (
          <>
            <dt>{tx("Resolves")}</dt>
            <dd>{rule.autoMitigate ? tx("By itself when the condition clears") : tx("Only when closed")}</dd>
          </>
        )}
        <dt>{tx("Notifies")}</dt>
        <dd>{rule.actionGroups.length ? rule.actionGroups.join(", ") : tx("Nobody: no action group")}</dd>
      </dl>
      <section className={styles.block} aria-label={tx("Watches")}>
        <h3 className={styles.blockTitle}>{tx("Watches")}</h3>
        <ul className={styles.list}>
          {rule.scopes.map((s) => (
            <li key={s.id} className={styles.listItem}>
              <span className={styles.listMain} title={s.id}>
                <Scope scope={s} />
              </span>
              <span className={styles.listEnd}>{kindLabel(s.kind)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.block} aria-label={tx("Last firings")}>
        <h3 className={styles.blockTitle}>
          {rule.fired30d ? tx`Fired ${rule.fired30d} times in 30 days` : tx("Not fired in 30 days")}
        </h3>
        {rule.firings.length > 0 && (
          <ul className={styles.list}>
            {rule.firings.slice(0, firings).map((f) => {
              const at = timeOf(f.startedAt);
              const end = timeOf(f.resolvedAt);
              return (
                <li key={f.id} className={styles.listItem}>
                  <Mark state={end === null ? "failing" : "healthy"} iconOnly tip={f.condition || f.state} />
                  <span className={styles.listMain} title={f.target}>
                    {f.target.split("/").at(-1)}
                  </span>
                  <span className={styles.listEnd}>
                    {at === null ? "–" : clockOrDay(at)}
                    {at !== null && end !== null && <> · {duration(end - at)}</>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <ShowMore left={rule.firings.length - firings} step={8} onMore={moreFirings} />
      </section>
      <div className={styles.actions}>
        <Button
          size="small"
          disabled={!env}
          onClick={() => void silenceRule()}
          title={tx`Nobody is notified for ${lasts}; the rule keeps running`}
        >
          {tx`Silence for ${lasts}…`}
        </Button>
        <Button size="small" variant="ghost" onClick={ask}>
          Ask the Lead about this
        </Button>
      </div>
      <CopyRule rule={rule} />
    </>
  );
}

function Scope({ scope }: { scope: AzScopeRef }) {
  const route = scope.environment ? routeOfResource(scope.environment, scope) : null;
  return route ? <InLink to={route}>{scope.name}</InLink> : <>{scope.name}</>;
}

const HOW: Readonly<Record<Counterpart["how"], string>> = {
  matched: "Matched",
  kept: "Kept as is",
  missing: "No such resource there",
};

/** "Make like this for another environment…": the other environment's resources, then the command. */
function CopyRule({ rule }: { rule: AzAlertRuleDetail }) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const overview = useAzure((s) => s.overview.value?.environments ?? null);
  const [open, setOpen] = useState(false);
  useWantOverview("alert-rule-copy", open);
  const others = (config?.environments ?? []).filter((e) => e.name !== rule.environment);
  const [target, setTarget] = useState<string | null>(null);
  const to = target ?? others[0]?.name ?? null;
  if (!rule.template || !rule.environment || !others.length) return null;
  if (!open)
    return (
      <div className={styles.actions}>
        <Button size="small" onClick={() => setOpen(true)}>
          Make like this for another environment…
        </Button>
      </div>
    );
  const fromView = overview?.find((e) => e.name === rule.environment);
  const toView = overview?.find((e) => e.name === to);
  const toEnv = config?.environments.find((e) => e.name === to);
  const subscription = toEnv?.subscription || config?.subscription || "";
  const mapping =
    fromView && toView
      ? mapCopy(
          {
            id: rule.id,
            name: rule.name,
            scopes: rule.scopes.map((s) => s.id),
            actionGroups: actionGroupIds(rule.kind, rule.template),
          },
          fromView,
          toView,
          subscription,
        )
      : null;
  const missing = mapping ? [...mapping.scopes, ...mapping.actionGroups].filter((c) => c.how === "missing").length : 0;
  const create = async () => {
    if (!mapping || !toEnv) return;
    const copy: RuleCopy = {
      name: mapping.name,
      subscription,
      resourceGroup: mapping.resourceGroup,
      scopes: mapping.scopes.filter((c) => c.how !== "missing").map((c) => c.id),
      actionGroups: mapping.actionGroups.filter((c) => c.how !== "missing").map((c) => c.id),
      env: envLabel(toEnv),
    };
    if (await askFirst(copyRule(rule, copy), { prod: toEnv.prod }))
      setTimeout(() => void refreshWaits(), READ_AGAIN_MS);
  };
  return (
    <section className={styles.block} aria-label={tx("Make like this for another environment")}>
      <h3 className={styles.blockTitle}>{tx("Make like this for another environment")}</h3>
      <div className={styles.toolbar}>
        <Select
          value={to}
          options={others.map((e) => ({ value: e.name, label: envLabel(e) }))}
          onChange={setTarget}
          aria-label={tx("Environment")}
        />
        <span className={styles.muted}>{mapping ? mapping.name : ""}</span>
      </div>
      {!mapping ? (
        <ReadingNow text={tx("Reading the environments…")} />
      ) : (
        <>
          <ul className={styles.list}>
            {[
              ...mapping.scopes.map((c) => ({ ...c, key: `scope ${c.id}` })),
              ...mapping.actionGroups.map((c) => ({ ...c, key: `group ${c.id}` })),
            ].map((c) => (
              <li key={c.key} className={styles.listItem}>
                <Mark state={c.how === "missing" ? "watch" : "healthy"} iconOnly tip={tx(HOW[c.how])} />
                <span className={styles.listMain} title={c.id}>
                  {c.id.split("/").at(-1)}
                </span>
                <span className={styles.listEnd}>{tx(HOW[c.how])}</span>
              </li>
            ))}
          </ul>
          {missing > 0 && (
            <span className={styles.warn}>
              {missing === 1
                ? tx("One resource has no match there; the copy leaves it out.")
                : tx`${missing} resources have no match there; the copy leaves them out.`}
            </span>
          )}
          <div className={styles.actions}>
            <Button
              size="small"
              disabled={!mapping.scopes.some((c) => c.how !== "missing")}
              onClick={() => void create()}
            >
              {tx`Create in ${toEnv ? envLabel(toEnv) : (to ?? "")}…`}
            </Button>
            <Button size="small" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
