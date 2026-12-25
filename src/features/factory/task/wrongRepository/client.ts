/** The three answers, each with what it says afterwards. */
import { t, tx } from "@/platform/i18n";
import { notifications } from "@/workbench/contributions";
import { taskName } from "../../shared/names";
import type { RepositoryId } from "../../shared/repositoryTypes";
import { act, onlyHere } from "../../store";
import type { WrongAsk } from "./model";

const move = (task: number, repository: RepositoryId) =>
  act({ type: "moveTask", task, repository });

const tell = (title: string, undo?: () => unknown) =>
  notifications().notify({
    level: "info",
    title,
    userInitiated: true,
    system: false,
    ...(undo && {
      actions: [
        { label: tx("Undo"), undo: true, run: onlyHere(() => void undo()) },
      ],
    }),
  });

const goesOn = (task: number, name: string) =>
  t("factory.wrongRepository.goesOn", { task: taskName(task), name });

export async function moveIt({ task, to, here }: WrongAsk): Promise<void> {
  if (await move(task, to.id))
    tell(goesOn(task, to.name), () => move(task, here.id));
}

export async function needsBoth({ task, to, here }: WrongAsk): Promise<void> {
  if (await act({ type: "needsBoth", task, repository: to.id }))
    tell(
      tx("Two sub-tasks, one in each repository. The brief waits for you."),
      () => move(task, here.id),
    );
}

/** The Builder goes on at once, so there is nothing to take back. */
export async function stayHere({ task, here }: WrongAsk): Promise<void> {
  if (await act({ type: "stayHere", task })) tell(goesOn(task, here.name));
}
