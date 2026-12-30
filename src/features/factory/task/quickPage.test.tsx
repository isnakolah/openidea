/** The page of a quick task: nothing on it speaks of checks. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { TaskCard } from "@/platform/ipc";
import { card, tableForTwo } from "../sample/table";
import { checksOf, detailOf } from "../sample/task-parts";
import { useFactory } from "../store";
import { activateTask } from "./activate";
import { Overview } from "./Overview";
import { taskSubViews } from "./taskViews";

let off = () => {};
beforeEach(() => {
  off = activateTask();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  useFactory.setState(useFactory.getInitialState(), true);
});

const quick = { tokens: 64_000, cap: 150_000, suite: null, workedMs: 0 };
const page = (over: Partial<TaskCard>) =>
  detailOf(card(60, { state: "building", ...over }), { checks: checksOf(["It works"]) });

function show(over: Partial<TaskCard>) {
  const detail = page(over);
  useFactory.setState({
    factory: { ...tableForTwo(), cards: [detail.card] },
    openTask: 60,
    details: new Map([[60, detail]]),
  });
  render(<Overview page={{ kind: "task", detail }} trouble={null} />);
  return taskSubViews().find((v) => v.id === "checks")!.count!(detail, tableForTwo());
}

it("has no criteria and no Checks view", () => {
  expect(show({ quick })).toBeNull();
  expect(screen.queryByRole("region", { name: "Acceptance criteria" })).toBeNull();
});

it("has both for any other task", () => {
  expect(show({})).toBe("0/1");
  expect(screen.getByRole("region", { name: "Acceptance criteria" })).toBeVisible();
});

it("is seen running only while there is something to see", () => {
  const enabled = () => actions.getAction("factory.task.seeRunning")!.enabled!({ arg: { task: 60 } } as never);
  show({ quick });
  expect(enabled()).toBe(false);
  cleanup();
  show({ quick, state: "needsYou" });
  expect(enabled()).toBe(true);
  cleanup();
  show({ state: "needsYou" });
  expect(enabled()).toBe(false);
});
