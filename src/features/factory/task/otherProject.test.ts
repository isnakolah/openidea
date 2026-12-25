import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommitSheet, FactoryReceipt, FactoryWorkDiff, ProjectInfo, TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideNotificationService } from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { setCommentBox, useCommentBox } from "../shared/comments";
import { startFactoryStore, useFactory } from "../store";
import { activityOf, setActivity, useActivity, writeInBox } from "./activityState";
import { useChangesPlace } from "./changesView";
import { leaveOut, useLeavingOf } from "./commit/moves";
import type { SheetRow } from "./commit/sheet";
import { showExchange, useStanding } from "./exchange";
import { setFlowsPlace, useFlowsPlace } from "./flowsPlace";
import { openOverviewForm, useOverviewForm } from "./overviewState";
import { useReadWork, useWorkBehind } from "./workSoFar";

let stop = () => {};
async function go(name: string) {
  vi.spyOn(sampleClient, "snapshot").mockResolvedValue(tableForTwo({ projectId: name }));
  act(() => useProject.setState({ project: { root: `/work/${name}` } as ProjectInfo }));
  await act(() => vi.waitFor(() => expect(useFactory.getState().factory?.projectId).toBe(name)));
}

beforeEach(async () => {
  vi.spyOn(sampleClient, "snapshot").mockResolvedValue(tableForTwo({ projectId: "orders" }));
  stop = startFactoryStore();
  await go("orders");
});
afterEach(() => {
  cleanup();
  stop();
  useProject.setState({ project: null });
  vi.restoreAllMocks();
});

it("starts task 12 of another project afresh, and has the first one's again when it is back", async () => {
  setActivity(12, { tab: "history" });
  writeInBox(12, "Half a sentence");
  setCommentBox(12, { comment: "jira:1", mode: "reply" });
  setFlowsPlace(12, { flow: "refund.http", step: 2 });
  openOverviewForm(12);
  showExchange(12, "q1");

  await go("payments");
  expect(activityOf(12).tab).toBe("all");
  expect(useActivity.getState().focus).toBeNull();
  expect(useFactory.getState().drafts).toEqual({});
  expect(useCommentBox.getState().boxes).toEqual({});
  expect(renderHook(() => useFlowsPlace(12)).result.current).toEqual({});
  expect(renderHook(() => useOverviewForm(12)).result.current).toBe(false);
  expect(useStanding.getState().pages).toEqual({});

  await go("orders");
  expect(activityOf(12).tab).toBe("history");
  expect(useCommentBox.getState().boxes[12]).toEqual({ comment: "jira:1", mode: "reply" });
  expect(renderHook(() => useFlowsPlace(12)).result.current).toEqual({ flow: "refund.http", step: 2 });
  expect(renderHook(() => useOverviewForm(12)).result.current).toBe(true);
  // The record says what became of a question.
  expect(useStanding.getState().pages).toEqual({});
});

it("opens the changes of a task where they were left in the same project only", async () => {
  const place = () => {
    const page = renderHook(() => useChangesPlace(12));
    return { path: () => page.result.current[0].path, go: page.result.current[1], leave: page.unmount };
  };
  const first = place();
  act(() => first.go({ path: "src/Refund.java" }));
  first.leave();

  await go("payments");
  const other = place();
  expect(other.path()).toBeUndefined();
  other.leave();

  await go("orders");
  expect(place().path()).toBe("src/Refund.java");
});

it("does not show the work of a task for the one with its number, also when the answer comes late", async () => {
  const at42 = task42("10:10");
  const building: TaskDetail = {
    ...at42,
    candidates: [],
    card: { ...at42.card, state: "building", candidate: null },
    workspace: { ...at42.workspace, state: "ready", path: "/work/orders.worktrees/42" },
  };
  const patch = (file: string) =>
    `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+new\n`;
  const diff = vi.spyOn(sampleClient, "workDiff").mockResolvedValue({ base: "1", diff: patch("Refund.java") });
  const page = () =>
    renderHook(() => {
      useReadWork(building);
      return useWorkBehind(building);
    });
  const first = page();
  await vi.waitFor(() => expect(first.result.current?.files).toHaveLength(1));
  first.unmount();

  let answer!: (work: FactoryWorkDiff) => void;
  diff.mockReturnValue(new Promise((done) => (answer = done)));
  const again = page();
  again.unmount();
  await go("payments");
  const other = renderHook(() => useWorkBehind(building));
  expect(other.result.current).toBeNull();
  await act(async () => answer({ base: "1", diff: patch("Late.java") }));
  expect(other.result.current).toBeNull();
});

it("forgets the files on their way out of a commit of the first project", async () => {
  provideNotificationService({ notify: vi.fn() } as never);
  const path = "src/Refund.java";
  const sheet = { commits: [{ commit: "c1", files: [{ path }] }], note: null, undo: null, pushed: false };
  const detail = { ...task42("10:10"), sheet: sheet as unknown as CommitSheet };
  useFactory.setState({ details: new Map([[42, detail]]) });
  vi.spyOn(sampleClient, "act").mockResolvedValue({ task: null } as FactoryReceipt);
  await act(async () => void (await leaveOut(42, { path, name: "Refund.java" } as SheetRow)));
  const { result } = renderHook(() => useLeavingOf(42));
  expect(result.current).toHaveLength(1);
  await go("payments");
  expect(result.current).toHaveLength(0);
});
