import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { registerBuildToolLaunch } from "@/platform/buildModel";
import { setContext } from "@/platform/context";
import { commands, type BuildMark, type BuildTool, type ProjectInfo, type RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideNotificationService, publishWorkPlaces } from "@/workbench/contributions";
import { runBeforeLaunch } from "./beforeLaunch";
import { toggleBuildFirst } from "./places";
import { usePendingLaunches } from "./processes";
import { prepareLaunch, setBeforeLaunchRunner, startRun } from "./store";
import { TOMCAT_BUILD_TASK, tomcatType } from "./tomcat";

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage = null;
  },
}));
vi.mock("@/platform/ipc", async (original) => {
  const ipc = await original<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    commands: {
      ...ipc.commands,
      runTomcatHome: vi.fn(async () => ({ status: "ok", data: { version: "Tomcat", libraries: [] } })),
      runTomcatBuild: vi.fn(async () => ({ status: "ok", data: null })),
    },
  };
});
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  startRun: vi.fn(),
}));

const config: RunConfig = {
  id: "app",
  name: "Application",
  kind: "shell",
  command: "start",
  args: [],
  env: {},
  cwd: null,
  detected: false,
  isTest: false,
  debugAdapter: null,
};

function buildProvider(tool: BuildTool) {
  return vi.fn(() => ({ ...config, id: tool, kind: tool, command: tool, cwd: "web" }));
}

const start = vi.mocked(startRun);
const build = vi.mocked(commands.runTomcatBuild);
afterEach(() => {
  setBeforeLaunchRunner(null);
  start.mockReset();
  build.mockClear();
});

describe("before-launch build tool tasks", () => {
  it.each(["maven", "gradle"] as const)("waits for %s to exit before starting the next task", async (tool) => {
    const provider = buildProvider(tool);
    const dispose = registerBuildToolLaunch(provider);
    try {
      start.mockResolvedValue({ status: "running" } as never);
      const done = runBeforeLaunch(
        {
          ...config,
          beforeLaunch: [
            { kind: tool, target: "clean test", projectDir: "web" },
            { kind: "command", target: "echo next" },
          ],
        },
        [config.id],
        false,
      );
      expect(provider).toHaveBeenCalledWith(tool, "clean test", "web");
      expect(start).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ kind: tool, command: tool, cwd: "web", id: `${tool}:before:app` }),
        undefined,
        undefined,
        expect.objectContaining({ chain: [config.id], show: false }),
      );
      start.mock.calls[0]![3]!.onExit!(0, false);
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
      expect(start.mock.calls[1]![0].command).toBe("echo next");
      start.mock.calls[1]![3]!.onExit!(0, false);
      await expect(done).resolves.toBe(true);
    } finally {
      dispose();
    }
  });

  it.each(["maven", "gradle"] as const)("aborts the launch after a non-zero exit from %s", async (tool) => {
    const dispose = registerBuildToolLaunch(buildProvider(tool));
    try {
      start.mockResolvedValue({ status: "running" } as never);
      const done = runBeforeLaunch(
        {
          ...config,
          beforeLaunch: [
            { kind: tool, target: "test", projectDir: "web" },
            { kind: "command", target: "echo next" },
          ],
        },
        [config.id],
      );
      start.mock.calls[0]![3]!.onExit!(1, false);
      await expect(done).resolves.toBe(false);
      expect(start).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it("aborts when the selected build project is no longer available", async () => {
    const dispose = registerBuildToolLaunch(() => null);
    try {
      await expect(
        runBeforeLaunch({ ...config, beforeLaunch: [{ kind: "maven", target: "verify", projectDir: "removed" }] }, []),
      ).resolves.toBe(false);
      expect(start).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });
});

describe("Tomcat artifact build", () => {
  it.each([false, true])("runs other tasks before the artifact build, only once (ordered: %s)", async (ordered) => {
    setBeforeLaunchRunner(runBeforeLaunch);
    start.mockResolvedValue({ status: "running" } as never);
    const tomcat: RunConfig = {
      ...config,
      kind: "tomcat",
      params: { deployment: "artifact", artifact: "maven:app/pom.xml", buildArtifact: "true" },
      beforeLaunch: [{ kind: "command", target: "echo prepare" }, ...(ordered ? [{ kind: TOMCAT_BUILD_TASK }] : [])],
    };
    const ready = prepareLaunch(tomcat);
    expect(build).not.toHaveBeenCalled();
    start.mock.calls[0]![3]!.onExit!(0, false);
    await expect(ready).resolves.toBe(true);
    expect(build).toHaveBeenCalledTimes(ordered ? 1 : 0);
    await tomcatType.prepareLaunch!(tomcat);
    expect(build).toHaveBeenCalledTimes(1);
  });
});

describe("in a project with a factory", () => {
  const ROOT = "/w/orders";
  const LATE = "/w/orders.worktrees/CRT-733";
  const place = (task: number | null, root: string, ref: string) => ({
    id: task === null ? "project" : `task:${task}`,
    root,
    ref,
    title: ref,
    branch: null,
    task,
    isProject: task === null,
    order: task ?? 0,
  });
  const compiled: RunConfig = { ...config, kind: "cargo", command: "cargo", args: ["run"], cwd: ROOT };
  const notify = vi.fn();
  const builds: { action: string; arg: unknown }[] = [];
  let result = "success";
  let marks: Partial<BuildMark>[] = [];
  let offs: (() => void)[] = [];

  beforeEach(() => {
    localStorage.clear();
    builds.length = 0;
    result = "success";
    marks = [];
    notify.mockClear();
    provideNotificationService({ notify });
    commands.buildMarks = vi.fn(async () => ({ status: "ok" as const, data: marks as BuildMark[] }));
    useProject.setState({ project: { root: ROOT, name: "orders", trusted: true } as ProjectInfo });
    publishWorkPlaces({
      factory: true,
      tab: "project",
      places: [place(null, ROOT, "orders"), place(52, LATE, "CRT-733")],
    });
    offs = ["build.buildProject", "build.buildModule"].map((action) =>
      registerAction({
        id: action,
        title: action,
        run: async ({ arg }) => {
          builds.push({ action, arg });
          setContext("build.lastStatus", result);
        },
      }),
    );
  });
  afterEach(() => {
    offs.forEach((off) => off());
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    useProject.setState({ project: null });
    localStorage.clear();
  });

  it("runs the tasks where the configuration starts", async () => {
    start.mockResolvedValue({ status: "running" } as never);
    const withTasks = {
      ...config,
      beforeLaunch: [{ kind: "build" }, { kind: "command", target: "echo next" }],
    } as RunConfig;
    const done = runBeforeLaunch(withTasks, [config.id], false, undefined, LATE);
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(builds).toEqual([{ action: "build.buildProject", arg: { activate: false, place: LATE } }]);
    expect(start.mock.calls[0]![3]).toMatchObject({ place: LATE });
    start.mock.calls[0]![3]!.onExit!(0, false);
    await expect(done).resolves.toBe(true);
  });

  it("builds in the project for a run of the project, whatever place is shown", async () => {
    await runBeforeLaunch({ ...config, beforeLaunch: [{ kind: "build" }] } as RunConfig, [config.id]);
    expect(builds).toEqual([{ action: "build.buildProject", arg: { activate: false, place: ROOT } }]);
  });

  it("builds first what is compiled, unless a build passed and nothing changed since", async () => {
    setBeforeLaunchRunner(runBeforeLaunch);
    await expect(prepareLaunch(compiled, [], undefined, undefined, LATE)).resolves.toBe(true);
    expect(builds).toEqual([{ action: "build.buildProject", arg: { activate: false, place: LATE } }]);
    marks = [{ root: LATE, running: false, result: "passed", changedSince: null, known: true }];
    await expect(prepareLaunch(compiled, [], undefined, undefined, LATE)).resolves.toBe(true);
    expect(builds).toHaveLength(1);
    marks = [{ ...marks[0], changedSince: "Shop.rs" }];
    await prepareLaunch(compiled, [], undefined, undefined, LATE);
    expect(builds).toHaveLength(2);
    // What passed in the worktree says nothing about the project.
    await prepareLaunch(compiled);
    expect(builds[2]?.arg).toMatchObject({ place: ROOT });
  });

  it("builds only the folder of the configuration in a place that was never built", async () => {
    setBeforeLaunchRunner(runBeforeLaunch);
    await prepareLaunch({ ...compiled, cwd: `${ROOT}/api` }, [], undefined, undefined, LATE);
    expect(builds).toEqual([
      {
        action: "build.buildModule",
        arg: { target: `${LATE}/api`, activate: false, wait: true, place: LATE },
      },
    ]);
  });

  it("does not build for a script, with the switch off, or before a commit check", async () => {
    setBeforeLaunchRunner(runBeforeLaunch);
    await prepareLaunch(config);
    await prepareLaunch(compiled, [], undefined, new AbortController().signal);
    toggleBuildFirst();
    await prepareLaunch(compiled);
    expect(builds).toEqual([]);
    toggleBuildFirst();
    await prepareLaunch(compiled);
    expect(builds).toHaveLength(1);
  });

  it("does not start after a failed build, nor while somebody else builds there", async () => {
    setBeforeLaunchRunner(runBeforeLaunch);
    result = "failed";
    await expect(prepareLaunch(compiled, [], undefined, undefined, LATE)).resolves.toBe(false);
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ level: "error", body: "Build failed" }));
    marks = [{ root: LATE, running: true, result: null, changedSince: null, known: true }];
    await expect(prepareLaunch(compiled, [], undefined, undefined, LATE)).resolves.toBe(false);
    expect(builds).toHaveLength(1);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: "A build runs in CRT-733. Run it when that is done." }),
    );
    expect(usePendingLaunches.getState().pending).toEqual([]);
  });
});
