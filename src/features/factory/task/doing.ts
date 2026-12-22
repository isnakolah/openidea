/** What the person does to a task from its page. */
import { tx } from "@/platform/i18n";
import type { Decision, Role, TaskDetail } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { answerDecision } from "../shared/decide";
import { act, loadTask, refused, useFactory } from "../store";
import { knownTicket, readTicket } from "./jira";
import { editThere } from "./open";

export const restartTask = (task: number) => act({ type: "restart", task });

/** Another member of the same role takes the task over. */
export const giveToAnother = (task: number, role: Role) =>
  act({ type: "assign", task, member: role === "tester" ? "Tester" : "Builder" });

/** The question who brings the task together with its branch, while it waits. */
export const mergeQuestion = (detail: TaskDetail): Decision | undefined =>
  [...(useFactory.getState().factory?.decisions ?? []), ...detail.decisions].find(
    (d) => d.task === detail.card.id && d.state === "waiting" && d.id.startsWith("merge-"),
  );

/** The person merges: the Builder stops, and the lines both changed open in the task's own files. */
export async function openMerge(task: number): Promise<void> {
  const { conflict } = useFactory.getState().details.get(task) ?? (await loadTask(task));
  if (!conflict) return;
  if (!conflict.withPerson && (await act({ type: "takeMerge", task })) === null) return;
  await editThere(task, conflict.branch);
}

/** Answers who merges: the Builder, or the person who has done it. */
export async function settleMerge(detail: TaskDetail, answer: "builder" | "merged"): Promise<void> {
  const question = mergeQuestion(detail);
  if (question) await answerDecision(question, answer);
}

/** Moves the task's ticket to status `to` in Jira, with a way back. */
export async function moveTicket(task: number, to: string): Promise<void> {
  const key = useFactory.getState().details.get(task)?.ticket?.key;
  if (!key) return;
  const before = knownTicket(key)?.status?.name;
  try {
    const { status, moved } = await factoryClient().ticketMove(key, to);
    await readTicket(key);
    notifications().notify({
      level: "info",
      title: tx`${key} is in ${status} in Jira`,
      actions: moved && before ? [{ label: "Undo", run: () => void moveTicket(task, before) }] : undefined,
    });
  } catch (error) {
    refused(tx`Couldn't move ${key} to ${to}`, error);
  }
}
