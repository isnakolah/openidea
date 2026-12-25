/** Where the person is in the steps, and the way back to now. */
import clsx from "clsx";
import { useMemo } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { breathing, Button, IconButton, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
import { calledIn } from "../shared/mentions";
import styles from "./follow.module.css";
import { isFailed, type FollowState, type Standing } from "./model";
import { did } from "./sentences";
import { catchUp, setList, showStep, turn } from "./store";
import type { WorkStep } from "./types";

const WORDS: Record<Standing["is"], string> = {
  nobody: "Done",
  paused: "Paused",
  asks: "Waits for you",
  failed: "Stopped",
  waits: "Waiting",
  held: "Stopped",
  done: "Done",
  live: "Live",
};

/** So many marks fit beside the rest in a wide tab; the ones around the shown step are drawn. */
const TICKS = 40;

function around(steps: readonly WorkStep[], at: number): readonly WorkStep[] {
  if (steps.length <= TICKS) return steps;
  const from = Math.min(Math.max(0, at - TICKS / 2), steps.length - TICKS);
  return steps.slice(from, from + TICKS);
}

interface FootProps {
  factory: FactorySnapshot;
  steps: readonly WorkStep[];
  step: WorkStep;
  total: number;
  more: boolean;
  standing: Standing;
  /** The person holds the picture. */
  held: boolean;
  /** The work went on since. */
  behind: boolean;
  /** Steps that were not seen. */
  fresh: number;
  lost: FollowState["lost"];
  list: boolean;
}

export function Foot(props: FootProps) {
  const { factory, steps, step, total, more, standing, held, behind, fresh, lost, list } = props;
  const tx = useTx();
  const at = steps.indexOf(step);
  const ticks = useMemo(() => around(steps, at), [steps, at]);
  const isLive = standing.is === "live";
  const count = Math.max(total, steps.at(-1)?.id ?? 0);
  return (
    <footer className={styles.foot}>
      <IconButton
        icon="chevron-left"
        size="small"
        title="Previous Step"
        shortcut="←"
        aria-disabled={(at <= 0 && !more) || undefined}
        onClick={() => turn(-1)}
      />
      <IconButton
        icon="chevron-right"
        size="small"
        title="Next Step"
        shortcut="→"
        aria-disabled={at === steps.length - 1 || undefined}
        onClick={() => turn(1)}
      />
      <div className={styles.ticks} role="group" aria-label={tx("Steps")}>
        {ticks.map((s, i) => {
          const tip = `${clock(s.startedMs)}  ${calledIn(s.member, factory.members)}: ${did(s, tx)}`;
          return (
            <button
              key={s.id}
              type="button"
              // The list and the arrow keys go through the same steps.
              tabIndex={-1}
              className={clsx(
                styles.tick,
                i > 0 && ticks[i - 1]!.member !== s.member && styles.other,
                isFailed(s) && styles.bad,
                s.id > step.id && styles.ahead,
              )}
              aria-current={s === step ? "step" : undefined}
              aria-label={tip}
              onClick={() => showStep(s.id)}
              {...tooltipAttrs(tip, undefined, true)}
            >
              <i aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <span className={styles.count}>{tx`Step ${step.id} of ${count}`}</span>
      <span className={styles.grow} />
      <IconButton
        icon="layers"
        size="small"
        title="Steps"
        className={styles.listButton}
        aria-expanded={list}
        onClick={() => setList(!list)}
      />
      {lost ? (
        <span className={styles.lost} role="status">
          {lost === "reconnecting" ? tx("Reconnecting…") : lost}
        </span>
      ) : behind ? (
        <>
          {fresh > 0 && <span className={styles.freshCount}>{tx`${fresh} new`}</span>}
          <Button
            size="small"
            variant="primary"
            onClick={catchUp}
            {...tooltipAttrs(tx("Go to now and stay with it"), "End", true)}
          >
            Catch Up
          </Button>
        </>
      ) : (
        <span className={styles.standing} data-follow-standing={held && isLive ? "still" : standing.is}>
          {isLive && !held && <i className={breathing} aria-hidden="true" />}
          {held && isLive ? tx("Held") : tx(WORDS[standing.is])}
        </span>
      )}
    </footer>
  );
}
