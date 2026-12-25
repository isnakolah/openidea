/** Tests and criteria: the counts first, then what failed and why. */
import { useTx } from "@/platform/i18n";
import type { StepBody, WorkStep } from "../types";
import styles from "../follow.module.css";
import { Rows } from "./Plan";
import { Output } from "./Run";

/** Most programs say their counts at the end; until then there is no bar. */
export function Tests({ step, body, secret }: { step: WorkStep; body: StepBody; secret: boolean }) {
  const tx = useTx();
  const { tests, kind, endedMs } = step;
  const ran = tests ? tests.passed + tests.failed : 0;
  const all = tests?.total ?? ran;
  const criteria = kind === "criteria";
  const count = () => {
    if (endedMs === null && tests && tests.total !== null)
      return criteria ? tx`${ran} of ${all} criteria` : tx`${ran} of ${all} tests`;
    if (criteria) return all === 1 ? tx("1 criterion") : tx`${all} criteria`;
    return all === 1 ? tx("1 test") : tx`${all} tests`;
  };
  const share = (n: number) => ({ width: `${all > 0 ? (n / all) * 100 : 0}%` });
  return (
    <>
      {tests && (
        <div className={styles.counts}>
          <div>
            <b>{count()}</b>
            <span className={styles.good}>{tests.passed === 1 ? tx("1 passes") : tx`${tests.passed} pass`}</span>
            {tests.failed > 0 && (
              <span className={styles.wrong}>{tests.failed === 1 ? tx("1 fails") : tx`${tests.failed} fail`}</span>
            )}
          </div>
          <div className={styles.bar} aria-hidden="true">
            <span className={styles.barBad} style={share(tests.failed)} />
            <span className={styles.barGood} style={share(tests.passed)} />
          </div>
        </div>
      )}
      <Rows rows={body.rows} />
      {body.rows.length === 0 && <Output body={body} secret={secret} />}
    </>
  );
}
