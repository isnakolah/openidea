/** What the scenes of runs promise. */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { projectRoot } from "@/features/run/places";
import { RunWidget } from "@/features/run/RunWidget";
import { useRun } from "@/features/run/store";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  provideToolWindowService,
  publishWorkPlaces,
  useDebugRunSessions,
} from "@/workbench/contributions";
import { setScene } from "../scene";
import { LATE_TREE, ROOT, treeOf } from "../task-files";
import { leadTalk } from "../talk";
import { runScenes } from "./run";

it("knows the issues its tasks are of, so that no page says Jira can't be read", () => {
  const { tickets, answers } = runScenes.RunTask!();
  expect(tickets).toHaveProperty("CRT-733");
  expect(answers).toBeTruthy();
});

it("names a thing in the Lead's words once", () => {
  // CRT-733 is the issue of #52: a line that has both names one thing twice.
  for (const { text } of leadTalk()) {
    const named = (text.match(/#52\b|\bCRT-733\b/g) ?? []).length;
    expect(named, text).toBeLessThanOrEqual(1);
  }
});

const nothing = new Proxy({}, { get: () => () => {} });
afterEach(() => {
  cleanup();
  setScene(null);
  useDebugRunSessions.setState({ sessions: [] });
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState(useProject.getInitialState(), true);
});

/** The run control of a scene, with the places the title bar would have been told of. */
async function control(name: string) {
  provideToolWindowService(nothing as never);
  provideNotificationService(nothing as never);
  useProject.setState({ project: { root: ROOT, name: "orders" } as never });
  const at = (task: number, ref: string) => ({
    id: `task:${task}`,
    root: treeOf(ref),
    ref,
    title: ref,
    branch: null,
    task,
    isProject: false,
    order: task,
  });
  publishWorkPlaces({
    factory: true,
    tab: "task:52",
    places: [
      { ...at(0, "orders"), id: "project", root: ROOT, task: null, isProject: true },
      at(45, "CRT-741"),
      at(52, "CRT-733"),
    ],
  });
  useRun.setState({ place: LATE_TREE });
  const scene = runScenes[name]!();
  setScene(scene);
  await act(async () => scene.open?.());
  expect(projectRoot()).toBe(ROOT);
  const { container } = render(<RunWidget />);
  return container.querySelector("[data-run-control]")!;
}

it.each([
  ["RunExit", "Exit 1"],
  ["RunFailed", "Failed"],
  ["RunPaused", "Paused"],
  ["RunElsewhere", "CRT-741"],
])("%s shows %s in the run control", async (name, words) => {
  expect(await control(name)).toHaveTextContent(words);
});

it("RunTwice has two runs of one configuration in one place, each with an id of its own", async () => {
  await control("RunTwice");
  const { sessions } = useRun.getState();
  expect(new Set(sessions.map((s) => s.id)).size).toBe(sessions.length);
  expect(sessions.filter((s) => s.root === LATE_TREE && s.config.id === "orders-api")).toHaveLength(2);
});
