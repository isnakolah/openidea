/** Where the agent widget, its activity card and the launcher take the user. */
import { editorService } from "@/workbench/contributions";
import { CHANGES_KIND, changesKey } from "./model";
import { openTask, setTasksUnread } from "./store";

/** The conversation, without moving to its answer. */
export const openChat = (task: string) => openTask(task);

/** The conversation, with the focus on the first answer of the request it waits on. */
export function openRequest(task: string) {
  openTask(task);
  void import("./requestFocus").then((m) => m.focusPendingAnswer());
}

/** A finished task's changes; looking at them counts as reading it. */
export function openReview(task: string) {
  setTasksUnread([task], false);
  void editorService().openInput({ kind: CHANGES_KIND, key: changesKey(task), data: { task } }, { focus: true });
}
