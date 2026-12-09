/**
 * The stage stepper's segments: done, current or to come, from the workflow's stages and the
 * session's place in them. When review sent the work back (round 2 and on) the current stage
 * says its round and the review stage is marked as the one the work returns to.
 */
export type StepState = "done" | "current" | "upcoming" | "back";

export interface Step {
  id: string;
  label: string;
  state: StepState;
}

/** The stage id that sends work back, and the one a pull request stays done in across rounds. */
const REVIEW = "review";
const PR = "pr";

export function stepperModel(
  stages: readonly { id: string; label: string }[],
  current: string | null | undefined,
  round: number,
  merged = false,
): Step[] {
  // Merged: every stage is done.
  if (merged) return stages.map((s) => ({ id: s.id, label: s.label, state: "done" }));
  const at = current ? stages.findIndex((s) => s.id === current) : -1;
  const looping = round > 1 && at >= 0 && stages[at]?.id !== REVIEW;
  return stages.map((s, i) => {
    let state: StepState = "upcoming";
    if (at < 0) state = "upcoming";
    else if (i < at) state = "done";
    else if (i === at) state = "current";
    else if (looping && s.id === REVIEW) state = "back";
    else if (looping && s.id === PR) state = "done";
    return { id: s.id, label: s.label, state };
  });
}
