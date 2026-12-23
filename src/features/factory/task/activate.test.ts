import { afterEach, expect, it, vi } from "vitest";
import { executeAction, getAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { setLocale } from "@/platform/i18n";
import * as contributions from "@/workbench/contributions";
import { placeItems, useContributions } from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { flowScenes } from "../sample/flows";
import { currentScene, setScene } from "../sample/scene";
import { taskPageScenes } from "../sample/scenes/taskPage";
import { proof } from "../sample/task-parts";
import { useFactory } from "../store";
import { activateTask } from "./activate";
import { ticketScenes } from "../sample/ticket";
import { readTicket } from "./jira";
import { taskInput, ticketInput } from "./places";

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
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Moved CRT-733 to Review." }));
  notify.mock.lastCall![0].actions[0].run();
  await vi.waitFor(() => expect(status()).toBe("In Progress"));
});

it("brings what starts in a task's place, and Start Now, for as long as it is on", () => {
  const { factory, tasks } = flowScenes.Flow!();
  useFactory.setState({ factory, details: new Map([[52, tasks![52]!]]) });
  const items = () =>
    placeItems({
      id: "task:52",
      root: "/dev/orders.worktrees/CRT-733",
      ref: "CRT-733",
      title: "Refuse orders after closing",
      branch: "fix/CRT-733",
      task: 52,
      isProject: false,
      order: 1,
    }).map((i) => i.id);
  const starts = () => ["factory.starts.follow", "factory.starts.now"].map((id) => getAction(id)?.id);
  stop = activateTask();
  expect(items()).toContain("checks:52");
  expect(starts()).toEqual(["factory.starts.follow", "factory.starts.now"]);
  stop();
  stop = () => {};
  expect(items()).toEqual([]);
  expect(starts()).toEqual([undefined, undefined]);
});

it("names the tab after the ticket of a task, else after its number, with the sign of what it is", () => {
  stop = activateTask();
  const kindOf = (kind: string) => useContributions.getState().editorKinds.get(kind)!;
  const tab = (task: number) => {
    const input = taskInput({ task, view: "place" });
    const kind = kindOf(input.kind);
    return [kind.title(input), typeof kind.icon === "function" ? kind.icon(input) : kind.icon];
  };
  useFactory.setState({ factory: ticketScenes.TicketLinked!().factory });
  const { cards } = useFactory.getState().factory!;
  const titleOf = (id: number) => cards.find((c) => c.id === id)!.title;
  expect(tab(52)).toEqual([`CRT-733 ${titleOf(52)}`, "people"]);
  expect(tab(57)).toEqual([`CRT-820 ${titleOf(57)}`, "ticket"]);
  expect(tab(999)[0]).toBe("#999");
  const alone = ticketInput("CRT-999");
  expect(kindOf(alone.kind).title(alone)).toBe("CRT-999");
});

it("names the tab of evidence of no task in the person's language", async () => {
  stop = activateTask();
  const input = taskInput({ task: 0, view: "proof", proof: proof("p-tab", "log", "Play tests on the merged result") });
  const title = () => useContributions.getState().editorKinds.get(input.kind)!.title(input);
  expect(title()).toBe("Play tests on the merged result");
  await setLocale("zh");
  expect(title()).toBe("对合并结果的试玩测试");
  await setLocale("en");
});
