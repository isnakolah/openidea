/** Where a session stands in the workflow: one segment per stage, done, current or to come. */
import clsx from "clsx";
import type { WorkflowStage } from "@/bindings";
import { useTx } from "@/platform/i18n";
import type { StageProgress, StageTone } from "./workflowModel";
import styles from "./StageBar.module.css";

type Stage = Pick<WorkflowStage, "id" | "label">;

/** The current stage's name, with its round once review sent the work back: `Build · round 2`. */
export function useStageName(progress: StageProgress): string {
  const tx = useTx();
  const label = tx(progress.label);
  return progress.round > 1 ? tx`${label} · round ${progress.round}` : label;
}

function segmentClass(i: number, progress: StageProgress, tone: StageTone) {
  if (i + 1 < progress.index) return styles.done;
  if (i + 1 === progress.index) return clsx(styles.current, tone === "needsYou" && styles.needsYou);
  return undefined;
}

/** A row's bar and `6/6 Review`, with what holds it: `3/6 Build · agent working`. */
export function MiniStageBar({
  progress,
  tone = "idle",
  note = null,
}: {
  progress: StageProgress;
  tone?: StageTone;
  note?: string | null;
}) {
  const tx = useTx();
  const name = useStageName(progress);
  const stage = `${progress.index}/${progress.total} ${name}`;
  const text = note ? `${stage} · ${tx(note)}` : stage;
  return (
    <span className={styles.miniWrap} title={text}>
      <span className={styles.mini} aria-hidden="true">
        {Array.from({ length: progress.total }, (_, i) => (
          <span key={i} className={clsx(styles.miniSegment, segmentClass(i, progress, tone))} />
        ))}
      </span>
      <span className={styles.miniText}>{text}</span>
    </span>
  );
}

/** The details pane's bar, each stage named under its segment. */
export function StageBar({
  stages,
  progress,
  tone = "idle",
}: {
  stages: readonly Stage[];
  progress: StageProgress;
  tone?: StageTone;
}) {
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
        <span key={s.id} className={clsx(styles.segment, segmentClass(i, progress, tone))} />
      ))}
      {stages.map((s, i) => (
        <span
          key={`${s.id}:label`}
          className={clsx(
            styles.label,
            i + 1 === progress.index && styles.labelCurrent,
            i + 1 === progress.index && tone === "needsYou" && styles.labelNeedsYou,
          )}
          title={tx(s.label)}
        >
          {i + 1 === progress.index ? name : tx(s.label)}
        </span>
      ))}
    </div>
  );
}
