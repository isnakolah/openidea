/** What the person changes in a brief, and its approval. */
import { act, dropDraft, loadTask, useFactory } from "../../store";
import { answerDraft, landingDraft, type Chosen } from "./model";
import {
  briefOf,
  type Brief,
  type BriefAction,
  type BriefChange,
} from "./types";
import type { RepositoryId } from "../../shared/repositoryTypes";

/** `false` when it was refused, which is shown; the brief is read again, for it may be another one by now. */
async function send(action: BriefAction): Promise<boolean> {
  if (await act(action)) return true;
  await loadTask(action.task).catch(() => undefined);
  return false;
}

/** The brief as this window has it now. */
export const briefNow = (task: number): Brief | null => {
  const detail = useFactory.getState().details.get(task);
  return detail ? briefOf(detail) : null;
};

/** Changes the row of `repository`, against the brief that is on the screen. */
export async function changeBrief(
  task: number,
  repository: RepositoryId,
  change: BriefChange,
): Promise<boolean> {
  const brief = briefNow(task);
  return (
    !!brief &&
    send({
      type: "changeBrief",
      task,
      repository,
      change,
      revision: brief.revision,
    })
  );
}

/** What was chosen here is the host's now. */
export function forgetChosen(task: number, brief: Brief): void {
  for (const place of [
    landingDraft(task),
    ...brief.questions.map((q) => answerDraft(task, q.id)),
  ])
    dropDraft(place);
}

export const approval = (
  task: number,
  brief: Brief,
  { landing, answers }: Chosen,
): BriefAction => ({
  type: "approveBrief",
  task,
  landing,
  answers,
  revision: brief.revision,
});

export async function approveBrief(
  task: number,
  brief: Brief,
  chosen: Chosen,
): Promise<boolean> {
  if (!(await send(approval(task, brief, chosen)))) return false;
  forgetChosen(task, brief);
  return true;
}

/** The Architect reads the ticket once more; `not`: it does not belong there. */
export const planAgain = (
  task: number,
  not: RepositoryId | null = null,
): Promise<boolean> => send({ type: "planAgain", task, not });
