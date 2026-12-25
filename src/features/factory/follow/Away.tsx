/** What happened while the person was away, in at most four lines made from the steps. */
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, IconButton, tooltipAttrs } from "@/ui";
import { clock, duration } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { RoleFace } from "../shared/RoleFace";
import styles from "./follow.module.css";
import { awayRows } from "./rows";
import { did } from "./sentences";
import { catchUp, showStep } from "./store";
import type { WorkStep } from "./types";

interface AwayProps {
  factory: FactorySnapshot;
  steps: readonly WorkStep[];
  /** The last step the person saw before they left, and for how long they were gone. */
  seen: number;
  ms: number;
  onClose: () => void;
}

export function Away({ factory, steps, seen, ms, onClose }: AwayProps) {
  const tx = useTx();
  const title = tx`While you were away, ${duration(ms)}`;
  return (
    <section className={styles.away} aria-label={title} data-follow-away="">
      <header>
        <b>{title}</b>
        <span className={styles.grow} />
        <Button size="small" onClick={catchUp} {...tooltipAttrs(tx("Go to now"), "End", true)}>
          Catch Up
        </Button>
        <IconButton icon="close" size="small" title="Close" onClick={onClose} />
      </header>
      <ul>
        {awayRows(steps, seen).map(({ step, failed }) => (
          <li key={step.id}>
            <button
              type="button"
              onClick={() => showStep(step.id)}
              {...tooltipAttrs(tx("Show This Step"), undefined, true)}
            >
              <RoleFace role={step.role} title={calledIn(step.member, factory.members)} />
              <span className={failed ? styles.awayFailed : styles.awayDid}>{did(step, tx)}</span>
              <span className={styles.aside}>{clock(step.startedMs)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
