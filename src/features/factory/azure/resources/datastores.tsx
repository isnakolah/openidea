/** What the Redis and Storage pages share: which of several resources shows, and a long list of names. */
import { useTx } from "@/platform/i18n";
import type { AzNames, AzResource } from "@/platform/ipc";
import { tooltipAttrs } from "@/ui";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "../band/ListTools";
import type { AzState } from "../parts/Mark";
import { Card, Nothing } from "../pages/ResourceFrame";
import { serverState } from "../pages/resourceModel";
import { compact } from "./images";
import styles from "./datastores.module.css";

const NAMES = 25;

/** A resource's state from its provisioning state: `Succeeded` and `Running` are ready. */
export function provisionedState(state: string): AzState {
  const said = state.trim().toLowerCase();
  return serverState(said === "succeeded" || said === "running" ? "ready" : state);
}

/** One button per resource when there are several. */
export function ResourcePicker({
  resources,
  picked,
  label,
  onPick,
}: {
  resources: readonly Pick<AzResource, "id" | "name">[];
  picked: string | null;
  label: string;
  onPick: (name: string) => void;
}) {
  if (resources.length < 2) return null;
  return (
    <div role="group" aria-label={label} className={styles.picker}>
      {resources.map((r) => (
        <button
          key={r.id}
          type="button"
          className={styles.pick}
          aria-pressed={r.name === picked}
          onClick={() => onPick(r.name)}
          {...tooltipAttrs(r.name, undefined, true)}
        >
          <span>{r.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Names only (containers, queues, tables), filtered and shown 25 at a time. */
export function NameList({
  title,
  names,
  listKey,
  empty,
}: {
  title: string;
  names: AzNames;
  listKey: string;
  empty: string;
}) {
  const tx = useTx();
  const [filter, setFilter] = useListFilter(listKey);
  const rows = filtered(names.names, filter, (n) => n);
  const [shown, more] = usePaged(NAMES, filter);
  const sub = names.error
    ? undefined
    : names.more
      ? tx`more than ${compact(names.names.length)}`
      : names.names.length === 1
        ? tx("one")
        : compact(names.names.length);
  return (
    <Card title={title} sub={sub}>
      {names.error ? (
        <Nothing>{tx`Could not be listed: ${names.error}`}</Nothing>
      ) : names.names.length === 0 ? (
        <Nothing>{empty}</Nothing>
      ) : (
        <>
          {names.names.length > FILTER_FROM && (
            <div className={styles.filterRow}>
              <FilterBox value={filter} onChange={setFilter} label={tx("Filter the names")} />
            </div>
          )}
          {rows.length === 0 ? (
            <Nothing>{tx("Nothing matches the filter.")}</Nothing>
          ) : (
            <ul className={styles.names}>
              {rows.slice(0, shown).map((n) => (
                <li key={n} className={styles.name} {...tooltipAttrs(n, undefined, true)}>
                  {n}
                </li>
              ))}
            </ul>
          )}
          <ShowMore left={rows.length - shown} step={NAMES} onMore={more} />
        </>
      )}
    </Card>
  );
}
