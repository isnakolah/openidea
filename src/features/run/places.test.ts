import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectInfo, RunConfig, RunInfo, RunOwner } from "@/platform/ipc";

const ipc = vi.hoisted(() => ({
  runStart: vi.fn(),
  runStop: vi.fn(async () => ({ status: "ok", data: null })),
  runPlaceList: vi.fn(),
  runAttach: vi.fn(),
  javaResolveLaunch: vi.fn(),
  javaDebugAdapter: vi.fn(async () => ({ status: "ok", data: "java-debug" })),
  cancelRequest: vi.fn(async () => ({ status: "ok", data: null })),
}));
const events = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: { ...real.commands, ...ipc },
    onIdeEvent: (name: string, run: () => void) => {
      events.set(name, run);
      return () => events.delete(name);
    },
  };
});
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((m: unknown) => void) | null = null;
  },
}));
vi.mock("./dialogs", () => ({ confirmRerun: vi.fn(async () => true), confirmTerminate: vi.fn(async () => true) }));

import { useProject } from "@/platform/project";
import {
  keepPlace,
  provideNotificationService,
  provideToolWindowService,
  publishWorkPlaces,
  registerLaunchBuildFollower,
  type ToolWindowService,
} from "@/workbench/contributions";
import {
  agoText,
  buildsFirst,
  currentPlace,
  debugRefusalIn,
  followHostRuns,
  inPlace,
  pathIn,
  pickedIn,
  pickIn,
  placeFor,
  placeOfConfig,
  plainId,
  refusalIn,
  rootOfOldRun,
  toggleBuildFirst,
  useHostRuns,
} from "./places";
import { doNotStart, isWaiting, runProcesses } from "./processes";
import {
  followSessions,
  onRunExited,
  prepareLaunch,
  resetRuns,
  setBeforeLaunchRunner,
  showPlace,
  startRun,
  stopRunningInstances,
  useRun,
} from "./store";
import { followPlaces, liveRuns } from "./top";

const ROOT = "/w/orders";
const LATE = "/w/orders.worktrees/CRT-733";
const MENU = "/w/orders.worktrees/CRT-741";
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
const places = [place(null, ROOT, "orders"), place(52, LATE, "CRT-733"), place(45, MENU, "CRT-741")];
const openTab = (tab: string) => publishWorkPlaces({ factory: true, tab, places });

const api: RunConfig = {
  id: "api",
  name: "Orders API",
  kind: "shell",
  command: "serve",
  args: [],
  cwd: ROOT,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};
const you: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };
const tester: RunOwner = { ...you, kind: "member", name: "Tester", role: "tester", task: 52 };
const info = (over: Partial<RunInfo> = {}): RunInfo => ({
  id: 1,
  configId: api.id,
  name: api.name,
  pid: 10,
  running: true,
  pty: false,
  ...over,
});
const notify = vi.fn();
let ids = 0;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  ids = 0;
  ipc.runStart.mockImplementation(async (_config: RunConfig, root: string | null) => ({
    status: "ok",
    data: info({ id: ++ids, root: root ?? ROOT, owner: you, startedMs: Date.now() }),
  }));
  ipc.runPlaceList.mockResolvedValue({ status: "ok", data: [] });
  provideNotificationService({ notify });
  provideToolWindowService({ show: vi.fn(), hide: vi.fn() } as unknown as ToolWindowService);
  useProject.setState({ project: { root: ROOT, name: "orders", trusted: true } as ProjectInfo });
  useRun.setState({ configs: [api], loaded: true, selectedId: api.id });
  openTab("project");
});
afterEach(() => {
  setBeforeLaunchRunner(null);
  resetRuns(false);
  useHostRuns.setState({ runs: [] });
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
});

describe("where a start works", () => {
  it("is the place of the tab, or the one that is kept", () => {
    expect(currentPlace()).toBeNull();
    openTab("task:52");
    expect(currentPlace()).toBe(LATE);
    keepPlace("project");
    expect(currentPlace()).toBeNull();
    keepPlace(null);
    expect(currentPlace()).toBe(LATE);
  });

  it("is what the caller says, then that of the tab that runs again, then that of its folder", () => {
    expect(placeFor(api, undefined)).toBeNull();
    expect(placeFor(api, LATE)).toBe(LATE);
    expect(placeFor(api, ROOT)).toBeNull();
    expect(placeFor(api, null, { root: LATE })).toBeNull();
    expect(placeFor(api, undefined, { root: LATE })).toBe(LATE);
    expect(placeFor({ ...api, cwd: `${MENU}/web` }, undefined)).toBe(MENU);
    // What runs on another machine has the project's files.
    expect(placeFor({ ...api, target: { kind: "ssh" } as unknown as RunConfig["target"] }, LATE)).toBeNull();
  });

  it("refuses what can not run in a worktree, in the words of the host", () => {
    const before = (kind: string) => ({ ...api, beforeLaunch: [{ kind }] }) as RunConfig;
    expect(refusalIn(before("tool"), null)).toBeNull();
    expect(refusalIn(before("build"), LATE)).toBeNull();
    expect(refusalIn(before("tool"), LATE)).toBe(
      "'Orders API' can not run in CRT-733: an external tool runs before it, and that works only in the project.",
    );
    expect(refusalIn(before("buildArtifacts"), LATE)).toBe(
      "'Orders API' can not run in CRT-733: a build of artifacts runs before it, and that works only in the project.",
    );
    expect(refusalIn(before("tomcatBuild"), LATE)).toMatch(/a build of artifacts runs before it/);
    expect(refusalIn({ ...api, kind: "tomcat" }, LATE)).toBe(
      "'Orders API' can not run in CRT-733: Tomcat deploys only what the project builds. " +
        "Run it in the project, or open that folder as a project.",
    );
    expect(refusalIn({ ...api, kind: "spring-boot" }, LATE)).toBeNull();
  });

  it("refuses to debug Java there only when the Java language server is the debugger", async () => {
    const java: RunConfig = { ...api, kind: "application", module: "app", debugAdapter: "java-debug" };
    await expect(debugRefusalIn(java, null)).resolves.toBeNull();
    await expect(debugRefusalIn({ ...java, debugAdapter: "kotlin-debug-adapter" }, LATE)).resolves.toBeNull();
    await expect(debugRefusalIn(api, LATE)).resolves.toBeNull();
    expect(ipc.javaDebugAdapter).not.toHaveBeenCalled();
    await expect(debugRefusalIn(java, LATE)).resolves.toBe(
      "'Orders API' can not be debugged in CRT-733: the Java debugger knows only the files of the project. " +
        "Run it there, or open that folder as a project.",
    );
    expect(ipc.javaDebugAdapter).toHaveBeenCalledExactlyOnceWith(`${LATE}/app`);
    ipc.javaDebugAdapter.mockResolvedValueOnce({ status: "ok", data: "java-analyzer" });
    await expect(debugRefusalIn(java, LATE)).resolves.toBeNull();
  });

  it("leaves a path alone that is in the worktree already, also of one inside the project", () => {
    const inside = `${ROOT}/.worktrees/CRT-733`;
    expect(pathIn(inside, `${inside}/app`)).toBe(`${inside}/app`);
    expect(pathIn(inside, `${ROOT}/app`)).toBe(`${inside}/app`);
    expect(pathIn(inside, "app")).toBe(`${inside}/app`);
  });

  it("moves every path of a configuration that is debugged there, and only those of the project", () => {
    const moved = inPlace(
      {
        ...api,
        command: `${ROOT}/bin/api`,
        args: [`--config=${ROOT}/api.json`, "/w/orders-two/x"],
        cwd: "api",
        env: { DATA: `${ROOT}/data` },
        envFiles: [".env"],
      },
      LATE,
    );
    expect(moved).toMatchObject({
      id: "api",
      command: `${LATE}/bin/api`,
      args: [`--config=${LATE}/api.json`, "/w/orders-two/x"],
      cwd: `${LATE}/api`,
      env: { DATA: `${LATE}/data` },
      envFiles: [`${LATE}/.env`],
    });
    expect(placeOfConfig(moved)).toBe(LATE);
    expect(inPlace(moved, LATE)).toBe(moved);
    expect(inPlace(api, null)).toBe(api);
  });
});

describe("a start in a worktree", () => {
  it("tells the host the place and sends the configuration as it is", async () => {
    const session = await startRun(api, undefined, undefined, { place: LATE });
    expect(ipc.runStart).toHaveBeenCalledWith(
      expect.objectContaining({ id: "api", cwd: ROOT }),
      LATE,
      expect.anything(),
      expect.any(Number),
    );
    expect(session).toMatchObject({ root: LATE, status: "running", owner: you, config: { id: "api", cwd: LATE } });
    await startRun(api, undefined, undefined, { place: null });
    expect(ipc.runStart.mock.calls[1]![1]).toBeNull();
  });

  it("runs once in each place, and again in its own", async () => {
    await startRun(api, undefined, undefined, { place: LATE });
    await startRun(api, undefined, undefined, { place: null });
    expect(useRun.getState().sessions.map((s) => s.status)).toEqual(["running", "running"]);
    expect(ipc.runStop).not.toHaveBeenCalled();
    const again = startRun(api, undefined, undefined, { place: LATE });
    await vi.waitFor(() => expect(ipc.runStop).toHaveBeenCalledExactlyOnceWith(1));
    useRun.setState((s) => ({
      sessions: s.sessions.map((o) => (o.root === LATE ? { ...o, status: "finished", endedAt: 1 } : o)),
    }));
    await again;
    expect(useRun.getState().sessions).toHaveLength(2);
    expect(ipc.runStart).toHaveBeenCalledTimes(3);
  });

  it("builds the classes of a Java application from the module of that worktree", async () => {
    const java: RunConfig = {
      ...api,
      kind: "application",
      command: "java",
      args: ["-cp", "${classpath}", "orders.Main"],
      module: "app",
    };
    ipc.javaResolveLaunch.mockImplementation(async (module: string) => ({
      status: "ok",
      data: {
        build: "succeeded",
        projectRoot: null,
        classPaths: [`${module}/target/classes`],
        modulePaths: [],
        pathListSeparator: ":",
        javaHome: null,
        javaExec: "java",
        shortenCommandLine: null,
        errors: [],
        errorCount: 0,
        hints: [],
      },
    }));
    const follow = vi.fn(() => ({ onEvent: () => {}, finish: () => {} }));
    const off = registerLaunchBuildFollower(follow as never);
    await startRun(java, undefined, undefined, { place: LATE });
    await startRun(java, undefined, undefined, { place: null });
    off();
    // The Build window and the hammer show each build where it is made.
    expect(follow.mock.calls.map((call: unknown[]) => call[3])).toEqual([LATE, null]);
    expect(ipc.javaResolveLaunch.mock.calls.map(([module]) => module)).toEqual([`${LATE}/app`, "app"]);
    expect(ipc.runStart.mock.calls[0]).toEqual([
      expect.objectContaining({ args: ["-cp", `${LATE}/app/target/classes`, "orders.Main"], module: `${LATE}/app` }),
      LATE,
      expect.anything(),
      expect.any(Number),
    ]);
  });

  it("reruns a run of another window in a tab of its own, where it ran", async () => {
    const host = info({ id: 9, root: LATE, owner: tester });
    ipc.runAttach.mockResolvedValue({ status: "ok", data: { info: host, config: api, buffered: [] } });
    ipc.runStop.mockImplementationOnce(async () => {
      onRunExited(9, 0);
      return { status: "ok", data: null };
    });
    const [away] = runProcesses([], [], {}, false, new Set(), [host]);
    away!.rerun!();
    await vi.waitFor(() => expect(ipc.runStart).toHaveBeenCalledOnce());
    expect(ipc.runAttach).toHaveBeenCalledExactlyOnceWith(9, expect.anything());
    expect(ipc.runStop).toHaveBeenCalledExactlyOnceWith(9);
    expect(ipc.runStart.mock.calls[0]!.slice(0, 2)).toEqual([expect.objectContaining({ id: api.id }), LATE]);
    expect(useRun.getState().sessions).toHaveLength(1);
  });

  it("does not stop a run of another place for the debugger", async () => {
    await startRun(api, undefined, undefined, { place: LATE });
    await expect(stopRunningInstances(api)).resolves.toBe(true);
    expect(ipc.runStop).not.toHaveBeenCalled();
  });

  it("refuses before anything that comes before the launch has run", async () => {
    const runner = vi.fn(async () => true);
    setBeforeLaunchRunner(runner);
    const tool = { ...api, beforeLaunch: [{ kind: "tool", target: "lint" }] } as RunConfig;
    expect(await startRun(tool, undefined, undefined, { place: LATE })).toBeNull();
    expect(runner).not.toHaveBeenCalled();
    expect(ipc.runStart).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        title: "'Orders API' was not started",
        body: expect.stringMatching(/an external tool runs before it/),
      }),
    );
    await startRun(tool, undefined, undefined, { place: null });
    expect(runner).toHaveBeenCalledOnce();
  });

  it("passes the place on to what runs before it, and only then", async () => {
    const runner = vi.fn(async () => true);
    setBeforeLaunchRunner(runner);
    const build = { ...api, beforeLaunch: [{ kind: "build" }] } as RunConfig;
    await prepareLaunch(build, [], true, undefined, LATE);
    expect(runner).toHaveBeenLastCalledWith(build, ["api"], true, undefined, LATE);
    await prepareLaunch(build, [], true);
    expect(runner).toHaveBeenLastCalledWith(build, ["api"], true);
  });

  it("can be given up while it stands in line", async () => {
    let answer = (_: unknown) => {};
    ipc.runStart.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const started = startRun(api, undefined, undefined, { place: LATE });
    await vi.waitFor(() => expect(ipc.runStart).toHaveBeenCalled());
    const waiting = info({ id: 7, running: false, pid: null, root: LATE, owner: you });
    const session = () => useRun.getState().sessions[0]!;
    expect(isWaiting(session(), [])).toBe(false);
    expect(isWaiting(session(), [{ ...waiting, root: MENU }])).toBe(false);
    expect(isWaiting(session(), [waiting])).toBe(true);
    doNotStart(session());
    expect(ipc.cancelRequest).toHaveBeenCalledWith(ipc.runStart.mock.calls[0]![3]);
    expect(session()).toMatchObject({ status: "finished", stopped: true });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Orders API will not start.", key: "run.notStarted:Orders API" }),
    );
    answer({ status: "error", error: { kind: "cancelled", message: "cancelled" } });
    await started;
    expect(session().status).toBe("finished");
  });

  it("ends without an error when it is given up from the list of limits", async () => {
    ipc.runStart.mockResolvedValueOnce({ status: "error", error: { kind: "cancelled", message: "cancelled" } });
    await startRun(api, undefined, undefined, { place: LATE });
    expect(useRun.getState().sessions[0]).toMatchObject({ status: "finished", stopped: true });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("what the host says", () => {
  it("is asked again when runs changed, and only with a factory", async () => {
    const told = vi.fn();
    const off = followHostRuns(told);
    await vi.waitFor(() => expect(told).toHaveBeenCalledWith([]));
    const run = info({ root: LATE, owner: tester, port: 5002, startedMs: 1 });
    ipc.runPlaceList.mockResolvedValue({ status: "ok", data: [run] });
    events.get("runsChanged")!();
    await vi.waitFor(() => expect(useHostRuns.getState().runs).toEqual([run]));
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    expect(useHostRuns.getState().runs).toEqual([]);
    ipc.runPlaceList.mockClear();
    events.get("runsChanged")!();
    expect(ipc.runPlaceList).not.toHaveBeenCalled();
    off();
  });

  it("keeps the last list when a host from before places does not answer", async () => {
    ipc.runPlaceList.mockRejectedValue(new Error("unknown command"));
    const told = vi.fn();
    const off = followHostRuns(told);
    await vi.waitFor(() => expect(ipc.runPlaceList).toHaveBeenCalled());
    await Promise.resolve();
    expect(told).not.toHaveBeenCalled();
    off();
  });

  it("changes hands and learns its port without a new session", async () => {
    await startRun(api, undefined, undefined, { place: LATE });
    const before = useRun.getState().sessions;
    followSessions([info({ root: LATE, owner: you })]);
    expect(useRun.getState().sessions).toBe(before);
    followSessions([info({ root: LATE, owner: tester, port: 5002 })]);
    expect(useRun.getState().sessions[0]).toMatchObject({ owner: tester, port: 5002, root: LATE });
    const taken = { ...tester, kind: "you" as const, name: "", startedBy: "Tester", taken: true };
    followSessions([info({ root: LATE, owner: taken, port: 5002 })]);
    expect(useRun.getState().sessions[0]?.owner).toEqual(taken);
    // Taken over, it is the person's, and may come to the top.
    expect(liveRuns(useRun.getState().sessions, [])[0]).toMatchObject({ place: LATE, beside: false });
  });
});

describe("what was chosen", () => {
  it("is kept for each place, and the project's key keeps its meaning", () => {
    localStorage.setItem(`openidea.run.selected:${ROOT}`, "api");
    pickIn(LATE, "web");
    pickIn(MENU, "tests");
    expect([pickedIn(LATE), pickedIn(MENU)]).toEqual(["web", "tests"]);
    expect(localStorage.getItem(`openidea.run.selected:${ROOT}`)).toBe("api");
    pickIn(LATE, null);
    expect(pickedIn(LATE)).toBeNull();
    localStorage.setItem(`openidea.run.selectedIn:${ROOT}`, "{broken");
    expect(pickedIn(MENU)).toBeNull();
  });

  it("follows the tab, and leaves what the project shows alone", () => {
    const web = { ...api, id: "web" };
    useRun.setState({ configs: [api, web], topId: "web" });
    pickIn(LATE, "web");
    const off = followPlaces();
    openTab("task:52");
    expect(useRun.getState()).toMatchObject({ place: LATE, selectedId: "web", topId: null });
    // One that was removed gives way to the project's.
    pickIn(MENU, "gone");
    openTab("task:45");
    expect(useRun.getState()).toMatchObject({ place: MENU, selectedId: "api" });
    openTab("project");
    expect(useRun.getState()).toMatchObject({ place: null, selectedId: "api", topId: "web" });
    off();
  });

  it("is not lost when the place was shown before the configurations were read", () => {
    localStorage.setItem(`openidea.run.selected:${ROOT}`, "api");
    useRun.setState({ configs: [], loaded: false, selectedId: null });
    showPlace(LATE);
    useRun.setState({ configs: [api], loaded: true });
    showPlace(null);
    expect(useRun.getState().selectedId).toBe("api");
  });
});

describe("what the previous version stored", () => {
  it("names the configuration and the place of a run it started for a task", () => {
    expect(plainId("factory:52:npm:dev")).toEqual({ id: "npm:dev", task: 52 });
    expect(plainId("npm:dev")).toEqual({ id: "npm:dev", task: null });
    expect(rootOfOldRun("factory:52:npm:dev", null)).toBe(LATE);
    expect(rootOfOldRun("factory:7:npm:dev", `${MENU}/web`)).toBe(MENU);
    expect(rootOfOldRun("npm:dev", LATE)).toBeUndefined();
  });
});

it("builds first only what is compiled, has no list of its own, and only with a factory", () => {
  const cargo: RunConfig = { ...api, kind: "cargo", args: ["run"] };
  expect(buildsFirst(cargo)).toBe(true);
  expect(buildsFirst({ ...cargo, args: ["build"] })).toBe(false);
  expect(buildsFirst(api)).toBe(false);
  expect(buildsFirst({ ...cargo, beforeLaunch: [{ kind: "build" }] } as RunConfig)).toBe(false);
  toggleBuildFirst();
  expect(buildsFirst(cargo)).toBe(false);
  toggleBuildFirst();
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  expect(buildsFirst(cargo)).toBe(false);
});

it("says how long ago in words", () => {
  expect([0, 12, 60, 65].map((minutes) => agoText(minutes * 60_000))).toEqual([
    "just now",
    "12 min ago",
    "1 h ago",
    "1 h 5 min ago",
  ]);
});
