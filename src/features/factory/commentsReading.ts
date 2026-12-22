/** Reads a task's comments again in Jira and on its pull request. */
import { commands, nextRequestId, type TaskCommentsRead } from "@/platform/ipc";
import { factoryClient } from "./client";

/** `done` says what could not be read; the comments themselves arrive with the task. */
export function readComments(task: number): { done: Promise<TaskCommentsRead>; stop: () => void } {
  const request = nextRequestId();
  let over = false;
  const read = async () => factoryClient().readComments(request, task);
  const done = read().finally(() => (over = true));
  return { done, stop: () => void (over || commands.cancelRequest(request).catch(() => undefined)) };
}
