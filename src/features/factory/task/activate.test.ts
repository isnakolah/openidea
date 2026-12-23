import { afterEach, expect, it, vi } from "vitest";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import * as contributions from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/scene";
import { taskPageScenes } from "../sample/scenes/taskPage";
import { useFactory } from "../store";
import { activateTask } from "./activate";
import { readTicket } from "./jira";

let stop = () => {};
afterEach(() => {
  stop();
  vi.restoreAllMocks();
  setContext("projectOpen", false);
  setScene(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

it("moves the ticket of a task as the ticket's page does: the board is read again, and Undo moves it back", async () => {
  const notify = vi.fn();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  stop = activateTask();
  setContext("projectOpen", true);
  setScene(taskPageScenes.Task!());
  const { factory, tasks } = currentScene()!;
  useFactory.setState({ factory, openTask: 52, details: new Map([[52, tasks![52]!]]) });
  const status = () => currentScene()!.tickets!["CRT-733"]!.issue.status?.name;
  await readTicket("CRT-733");
  const board = vi.spyOn(sampleClient, "snapshot");

  await executeAction("factory.task.moveTicket", { task: 52, to: "Review" });
  expect(status()).toBe("Review");
  expect(board).toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Moved CRT-733 to Review" }));
  notify.mock.lastCall![0].actions[0].run();
  await vi.waitFor(() => expect(status()).toBe("In Progress"));
});
