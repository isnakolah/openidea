/** What the person does to a task from its page. */
import { tx } from "@/platform/i18n";
import type { Role } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { taskName } from "../shared/names";
import { act, loadTask, useFactory } from "../store";
import { editThere, leaveTask, openTask } from "./open";
import { mergeAsked } from "./standing";

export const restartTask = (task: number) => act({ type: "restart", task });

/** Another member of the same role takes the task over. */
export const giveToAnother = (task: number, role: Role) =>
  act({ type: "assign", task, member: role === "tester" ? "Tester" : "Builder" });

/** The task leaves the board, with a way back, and the person is on the board again. */
export async function setAside(task: number): Promise<void> {
  const name = taskName(task);
  if (!(await act({ type: "setAside", task, reason: tx("Set aside by you") }))) return;
  leaveTask();
  notifications().notify({
    level: "info",
    title: tx`${name} is set aside.`,
    actions: [
      {
        label: "Undo",
        undo: true,
        run: () => void act({ type: "takeBack", task }).then((done) => done && openTask(task)),
      },
    ],
  });
}

/** The person merges: the Builder stops, and the lines both changed open in the task's own files. */
export async function openMerge(task: number): Promise<void> {
  const detail = useFactory.getState().details.get(task) ?? (await loadTask(task));
  if (!detail.conflict) return;
  const asked = mergeAsked(detail, useFactory.getState().factory?.decisions ?? []);
  // Taken once, the question waits for the person to say that it is done.
  if (!asked?.options.some((o) => o.id === "merged") && (await act({ type: "takeMerge", task })) === null) return;
  await editThere(task, { merge: detail.conflict.branch });
}
