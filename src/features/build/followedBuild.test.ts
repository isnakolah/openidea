import { expect, it } from "vitest";
import { useProject } from "@/platform/project";
import { followedBuild, showFollowedBuild } from "./followedBuild";
import { setMarksReader } from "./places";
import { resetBuildRun, useBuildRun } from "./store";

const root = "/p";

it("shows a build's problems where they are", () => {
  const output = JSON.stringify({
    isSuccess: false,
    problems: [{ message: "no such type", kind: "ERROR", group: "E1", file: "src/a.rs", line: 3, column: 5 }],
  });
  const state = followedBuild({ running: false, output, root });
  expect(state.status).toBe("failed");
  expect(state.messages).toEqual([
    {
      severity: "error",
      text: "no such type",
      path: "/p/src/a.rs",
      range: { start: { line: 2, col: 4 }, end: { line: 2, col: 4 } },
      code: "E1",
    },
  ]);
});

it("says how it ended, and keeps an error's text", () => {
  expect(followedBuild({ running: true, output: null, root }).status).toBe("running");
  expect(followedBuild({ running: false, output: '{"isSuccess":true,"problems":[]}', root }).status).toBe("success");
  const failed = followedBuild({ running: false, output: "No build system", root });
  expect([failed.status, failed.lines.length]).toEqual(["failed", 1]);
});

it("shows it as the agent's in its folder, asks the record, and leaves a build of the user's alone", () => {
  let asked = 0;
  setMarksReader(() => {
    asked++;
    return Promise.resolve([]);
  });
  useProject.setState({ project: { root, name: "orders" } as never });
  try {
    showFollowedBuild({ running: true, output: null, root });
    expect(useBuildRun.getState()).toMatchObject({ root, place: null, status: "running", by: { kind: "agent" } });
    expect(asked).toBe(1);
    useBuildRun.setState({ request: 7 as never, title: "mine" });
    showFollowedBuild({ running: false, output: '{"isSuccess":true}', root });
    expect(useBuildRun.getState()).toMatchObject({ title: "mine", status: "running" });
  } finally {
    useBuildRun.setState({ request: null });
    resetBuildRun();
    setMarksReader(null);
    useProject.setState({ project: null });
  }
});
