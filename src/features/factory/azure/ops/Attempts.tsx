/**
 * The earlier attempts of a run's stages and jobs that were run again: each attempt's state, how
 * long it took and what failed in it, opening to its jobs and steps.
 */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AdoAttempt } from "@/platform/ipc";
import { Icon } from "@/ui";
import { useNow } from "../../shared/format";
import { Mark, azStateWord } from "../parts/Mark";
import { recordState, took } from "../timeline";
import styles from "./ops.module.css";

export function Attempts({ attempts }: { attempts: readonly AdoAttempt[] }) {
  const tx = useTx();
  if (!attempts.length) return null;
  return (
    <section className={styles.block} aria-label={tx("Earlier attempts")}>
      <h3 className={styles.blockTitle}>{tx("Earlier attempts")}</h3>
      {attempts.map((a) => (
        <Attempt key={`${a.recordId}-${a.attempt}`} attempt={a} />
      ))}
    </section>
  );
}

function Attempt({ attempt: a }: { attempt: AdoAttempt }) {
  const tx = useTx();
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const root = a.records[0];
  const state = root ? recordState(root, a.records) : "notYet";
  const time = root ? took(root.startedAt, root.finishedAt, now) : null;
  const failed = a.records.filter((r) => r.kind === "task" && r.result === "failed").map((r) => r.name);
  const steps = failed.slice(0, 2).join(", ");
  const detail = [
    azStateWord(state),
    time,
    steps ? tx`failed at ${steps}` : "",
    !root ? tx("its timeline could not be read") : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={styles.attempt}>
      <button
        type="button"
        className={styles.disclose}
        aria-expanded={open}
        disabled={a.records.length < 2}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <Mark state={state} iconOnly size={12} tip={null} label="" />
        <span className={styles.groupName}>{tx`${a.name}: attempt ${a.attempt} of ${a.current}`}</span>
        <span className={styles.groupMeta} title={detail}>
          {detail}
        </span>
      </button>
      {open && (
        <ul className={styles.list}>
          {a.records.slice(1).map((r) => {
            const s = recordState(r, a.records);
            return (
              <li key={r.id} className={styles.listItem}>
                <Mark state={s} iconOnly size={12} label={azStateWord(s)} />
                <span className={styles.listMain} title={r.name}>
                  {r.kind === "job" ? r.name : `· ${r.name}`}
                </span>
                <span className={styles.listEnd}>{took(r.startedAt, r.finishedAt, now) ?? ""}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
