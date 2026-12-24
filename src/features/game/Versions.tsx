/** The game's versions: which one runs, what each changed, and the way back to any of them. */
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Version } from "@/platform/ipc";
import { Button } from "@/ui";
import { clockOf, Tag } from "./parts";
import { nameOfTask } from "./place";
import { usePlace } from "./source";
import styles from "./Game.module.css";

/** Shows what going back would undo; the factory asks there before it does. */
const restore = (version: number) => void executeAction("factory.manage.restore", { version });

const newestFirst = (versions: readonly Version[]) => [...versions].sort((a, b) => b.number - a.number);

/** What the last restore did, and how to undo it. */
export function RestoredNote() {
  const tx = useTx();
  const versions = newestFirst(usePlace((s) => s.factory?.versions) ?? []);
  const now = versions.find((v) => v.current);
  const undo = versions.find((v) => now && v.number < now.number);
  if (!now || now.restores === null || !undo) return null;
  return (
    <div className={styles.restored} role="status">
      <span>
        <b>{tx`Version ${now.restores} is back, as Version ${now.number}.`}</b>{" "}
        {tx`To undo this, restore Version ${undo.number}.`}
      </span>
      <Button size="small" icon="undo" onClick={() => restore(undo.number)}>
        {tx`Restore Version ${undo.number}`}
      </Button>
    </div>
  );
}

const DAY = 24 * 60 * 60_000;

export function VersionsTable() {
  const tx = useTx();
  const versions = newestFirst(usePlace((s) => s.factory?.versions) ?? []);
  const detail = usePlace((s) => s.detail);
  const factory = usePlace((s) => s.factory);
  const now = versions.find((v) => v.current);
  const from = (v: Version) => {
    if (v.restores !== null) return tx("Restored");
    if (v.task === null) return "";
    const round = v.task === detail?.card.id && detail.candidates.find((c) => c.commit === v.commit)?.round;
    const name = nameOfTask(v.task, { detail, factory });
    return round ? tx`${name}, round ${round}` : name;
  };
  const today = new Date(versions[0]?.atMs ?? 0).setHours(0, 0, 0, 0);
  const when = (ms: number) =>
    ms >= today
      ? clockOf(ms)
      : ms >= today - DAY
        ? tx("Yesterday")
        : new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <section className={styles.versions}>
      <h2>{tx("Versions")}</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{tx("Version")}</th>
            <th>{tx("What it changed")}</th>
            <th>{tx("From")}</th>
            <th>{tx("When")}</th>
            <th aria-label={tx("Restore")} />
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.number} className={clsx(v.current && styles.rowOn)}>
              <td>{v.current ? <b>{tx`Version ${v.number}`}</b> : tx`Version ${v.number}`}</td>
              <td>{v.current ? <b>{v.title}</b> : v.title}</td>
              <td>{from(v)}</td>
              <td>{when(v.atMs)}</td>
              <td>
                {v.current ? (
                  <Tag tone="accent">{tx("Running now")}</Tag>
                ) : v.number === now?.restores ? (
                  <Tag tone="quiet">{tx`Same as Version ${now.number}`}</Tag>
                ) : (
                  <Button size="small" variant="ghost" onClick={() => restore(v.number)}>
                    {tx`Restore Version ${v.number}`}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
