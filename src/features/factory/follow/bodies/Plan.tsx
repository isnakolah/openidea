/** Named rows with how each stands: points of a plan, tests, criteria, errors of a build. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import type { StepRow, StepRowState } from "../types";
import styles from "../follow.module.css";

const WORDS: Record<StepRowState, string> = {
  passed: "Done",
  failed: "Failed",
  running: "Running",
  waiting: "Waiting",
};

/** "7.6 s", "14 ms". */
const took = (ms: number): string => (ms < 1_000 ? `${Math.round(ms)} ms` : `${(ms / 1_000).toFixed(1)} s`);

function State({ state }: { state: StepRowState }) {
  const tx = useTx();
  return (
    <span className={clsx(styles.state, styles[state])} role="img" aria-label={tx(WORDS[state])}>
      {state === "passed" && <Icon name="check" size={16} />}
      {state === "failed" && <Icon name="close" size={16} />}
      {(state === "running" || state === "waiting") && <i aria-hidden="true" />}
    </span>
  );
}

export function Rows({ rows }: { rows: readonly StepRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className={styles.rows}>
      {rows.map(({ state, name, message, ms }, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- names may repeat; their order is the identity
        <li key={`${i}:${name}`} data-state={state}>
          <State state={state} />
          <span className={styles.rowText}>
            {name}
            {message && <span className={state === "failed" ? styles.wrong : styles.muted}>{message}</span>}
          </span>
          {ms !== null && <span className={styles.aside}>{took(ms)}</span>}
        </li>
      ))}
    </ul>
  );
}
