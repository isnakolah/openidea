/**
 * The alert processing rules that silence alerts: on now, starting later, and how many ended;
 * Remove… asks first.
 */
import { useTx } from "@/platform/i18n";
import type { AzAlertRule, AzSilence, AzSilences } from "@/platform/ipc";
import { Button } from "@/ui";
import { clockOrDay, duration } from "../../shared/format";
import { FILTER_FROM, FilterBox, ShowMore, filtered, useListFilter, usePaged } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import { Mark } from "../parts/Mark";
import { timeOf } from "../pages/numbers";
import type { PageReading } from "../pages/useAzureRead";
import { envLabel, useAzure } from "../store";
import { silenceLater, silenceOn } from "./alertGroups";
import { unsilence } from "./plans";
import sections from "../pages/sections.module.css";

const STEP = 10;

/** What a silence covers, in words: the rules it names. */
function covers(s: AzSilence, rules: readonly AzAlertRule[]): string {
  const names = s.conditions.flatMap((c) => {
    const field = c.field.toLowerCase();
    if (field === "alertruleid")
      return c.values.map(
        (v) => rules.find((r) => r.id.toLowerCase() === v.toLowerCase())?.name ?? v.split("/").at(-1) ?? v,
      );
    if (field === "alertrulename") return c.values;
    return [`${c.field} ${c.operator} ${c.values.join(", ")}`];
  });
  return names.join(", ");
}

export function Silences({
  reading,
  now,
  onChanged,
}: {
  reading: PageReading<AzSilences>;
  now: number;
  onChanged: () => void;
}) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const rules = useAzure((s) => s.alerts.value?.rules ?? []);
  const [filter, setFilter] = useListFilter("alerts.silences");
  const all = reading.value?.rules ?? [];
  const live = all.filter((s) => silenceOn(s, now) || silenceLater(s, now));
  const ended = all.length - live.length;
  const shown = filtered(
    live,
    filter,
    (s) => `${s.name} ${s.environment ?? ""} ${covers(s, rules)} ${s.description ?? ""}`,
  );
  const [count, more] = usePaged(STEP, filter);
  if (reading.value === null && !reading.error) return null;
  const remove = async (s: AzSilence) => {
    const prod = !!config?.environments.find((e) => e.name === s.environment)?.prod;
    if (await askFirst(unsilence(s), { prod })) setTimeout(onChanged, 10_000);
  };
  const label = (env: string | null) => {
    const e = config?.environments.find((x) => x.name === env);
    return e ? envLabel(e) : tx("Outside the environments");
  };
  return (
    <section className={sections.panel} aria-label={tx("Silenced")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Silenced")}</h2>
        <span className={sections.panelSub}>
          {live.length
            ? tx`${live.length} alert processing rules keep alerts from notifying`
            : tx("No alert is silenced")}
          {ended > 0 && <> · {tx`${ended} ended`}</>}
        </span>
        {live.length >= FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter silences")} />
          </span>
        )}
      </div>
      {reading.error && <p className={sections.stale}>{tx`Silences could not be read: ${reading.error}`}</p>}
      {reading.value?.errors.map((e) => (
        <p key={e} className={sections.stale}>
          {e}
        </p>
      ))}
      {shown.length > 0 && (
        <div className={sections.rows}>
          {shown.slice(0, count).map((s) => {
            const on = silenceOn(s, now);
            const start = timeOf(s.startsAt);
            const end = timeOf(s.endsAt);
            const what = covers(s, rules);
            const until = end === null ? "" : clockOrDay(end);
            const left = end === null ? "" : duration(end - now);
            return (
              <div key={s.id} className={sections.row}>
                <span className={sections.rowMark}>
                  <Mark state={on ? "watch" : "notYet"} iconOnly tip={on ? tx("Silenced now") : tx("Starts later")} />
                </span>
                <span className={sections.rowText}>
                  <span className={sections.rowTitle} title={what}>
                    {what || s.name}
                  </span>
                  <span className={sections.rowDetail} title={s.name}>
                    {label(s.environment)}
                    {on && end !== null && <> · {tx`until ${until}, ${left} left`}</>}
                    {!on && start !== null && <> · {tx`from ${clockOrDay(start)}`}</>}
                    {end === null && <> · {tx("no end")}</>}
                    {s.recurring && <> · {tx("repeats")}</>}
                    {s.createdBy && <> · {tx`by ${s.createdBy}`}</>}
                  </span>
                </span>
                <span className={sections.rowEnd}>
                  <Button size="small" onClick={() => void remove(s)}>
                    Remove…
                  </Button>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <ShowMore left={shown.length - count} step={STEP} onMore={more} />
      {reading.value?.more && <p className={sections.foot}>{tx("Only the first 200 are shown.")}</p>}
    </section>
  );
}
