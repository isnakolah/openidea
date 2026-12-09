/** Where a session stands in the workflow: one segment per stage, done, current or to come. */
import clsx from "clsx";
import type { WorkflowStage } from "@/bindings";
import { useTx } from "@/platform/i18n";
import type { StageProgress } from "./workflowModel";
import styles from "./StageBar.module.css";

type Stage = Pick<WorkflowStage, "id" | "label">;

/** The current stage's name, with its round once review sent the work back: `Build · round 2`. */
export function useStageName(progress: StageProgress): string {
  const tx = useTx();
  const label = tx(progress.label);
  return progress.round > 1 ? tx`${label} · round ${progress.round}` : label;
}

function segmentClass(i: number, progress: StageProgress) {
  if (i + 1 < progress.index) return styles.done;
  if (i + 1 === progress.index) return styles.current;
  return undefined;
}

/** A row's bar and `6/6 Review`. */
export function MiniStageBar({ progress }: { progress: StageProgress }) {
  const name = useStageName(progress);
  const text = `${progress.index}/${progress.total} ${name}`;
  return (
    <span className={styles.miniWrap} title={text}>
      <span className={styles.mini} aria-hidden="true">
        {Array.from({ length: progress.total }, (_, i) => (
          <span key={i} className={clsx(styles.miniSegment, segmentClass(i, progress))} />
        ))}
      </span>
      <span className={styles.miniText}>{text}</span>
    </span>
  );
}

/** The details pane's bar, each stage named under its segment. */
export function StageBar({ stages, progress }: { stages: readonly Stage[]; progress: StageProgress }) {
  const tx = useTx();
  const name = useStageName(progress);
  return (
    <div
      className={styles.bar}
      role="img"
      aria-label={tx`Stage ${progress.index} of ${progress.total}: ${name}`}
      style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
    >
      {stages.map((s, i) => (
        <span key={s.id} className={clsx(styles.segment, segmentClass(i, progress))} />
      ))}
      {stages.map((s, i) => (
        <span
          key={`${s.id}:label`}
          className={clsx(styles.label, i + 1 === progress.index && styles.labelCurrent)}
          title={tx(s.label)}
        >
          {i + 1 === progress.index ? name : tx(s.label)}
        </span>
      ))}
    </div>
  );
}
