/**
 * The stage stepper under the session header of a project with `.openidea/workflow.toml`:
 * the workflow's stages, done, current and to come, as the agent moves the session through them
 * (`workflow_stage`). In round 2 and on it says "Build · round 2" and marks review "Review ↺".
 * A session tagged Review steps through the review stages (Intro, Worktree, Pre-review, Comments,
 * Send) of `[review]` instead. A session that is not on a ticket or a stage keeps the plain header.
 */
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import clsx from "clsx";
import { sessionStages } from "../sessions/workflowModel";
import { stepperModel, type StepState } from "./stageStepperModel";
import { useMerged } from "./useWorkflowTitle";
import styles from "./StageStepper.module.css";

const STATE_TEXT: Record<StepState, string> = {
  done: "Done",
  current: "Current stage",
  upcoming: "To come",
  back: "The work returns here",
};

export function StageStepper({ task }: { task: AgentTask }) {
  const t = useTx();
  const workflow = useProjectWorkflow((s) => s.workflow);
  const merged = useMerged(task.id);
  const place = task.workflow;
  // A Review session (someone else's PR) steps through `[review] stages` instead.
  const review = place?.tag === "review";
  const stages = sessionStages(workflow, place?.tag ?? null);
  if (!stages.length || !place || (!place.stage && !place.ticketKey)) return null;
  const round = review ? 1 : (place.round ?? 1);
  // Once merged the last stage reads "Merged", as the stage-6 screen shows.
  const steps = stepperModel(stages, place.stage, round, merged && !review);
  const last = steps.length - 1;
  return (
    <ol
      className={styles.stepper}
      aria-label={t("Workflow stages")}
      data-testid="stage-stepper"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((s, i) => {
        const label =
          merged && !review && i === last
            ? t("Merged")
            : s.state === "current" && round > 1
              ? t`${s.label} · round ${round}`
              : s.state === "back"
                ? t`${s.label} ↺`
                : s.label;
        return (
          <li
            key={s.id}
            className={clsx(styles.step, styles[s.state])}
            aria-current={s.state === "current" ? "step" : undefined}
            title={`${label} · ${t(STATE_TEXT[s.state])}`}
          >
            <span className={styles.bar} aria-hidden="true" />
            <span className={styles.label}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
