import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { executeAction, executeActionFrom, getAction, isActionEnabled, registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { ProjectInfo, RunConfig, RunInfo, RunOwner } from "@/platform/ipc";
import {
  provideNotificationService,
  publishWorkPlaces,
  registerMenuGroup,
  registerRunConfigType,
  useDebugRunSessions,
  type DebugRunSession,
} from "@/workbench/contributions";
import { useContextMenuStore } from "@/ui";
import { useProject } from "@/platform/project";
import { applicationConfig } from "./application";
import { activate } from "./index";
import { ConfigChooserOverlay } from "./ConfigChooser";
import { RunningItem } from "./RunningItem";
import { RunWidget } from "./RunWidget";
import { useHostRuns } from "./places";
import { usePendingLaunches, useRunProcesses } from "./processes";
import { followSessions, resetRuns, selectConfig, useRun, type RunSession } from "./store";
import { selectedTarget } from "./sessionTargets";
import { putOnTop, shownConfigId } from "./top";
import { withAgentStart } from "./agentConfig";
import { useWebApps } from "./webApp";

const config = (id: string): RunConfig => ({
  id,
  name: id,
  kind: "shell",
  command: "sleep",
  args: ["60"],
  cwd: null,
  env: {},
  detected: false,
  isTest: false,
  debugAdapter: null,
});
const app = config("SdCloudOaApplication");
const npm = config("sdcloud-oa-vue3: npm run dev");
const run = (c: RunConfig, startedAt = 1): RunSession => ({
  id: c.id,
  config: c,
  runId: 1,
  status: "running",
  exitCode: null,
  startedAt,
  endedAt: null,
  stdinClosed: false,
});
const debug = (c: RunConfig, startedAt = 2): DebugRunSession => ({
  id: 1,
  configId: c.id,
  name: c.name,
  startedAt,
  paused: false,
  rerun: vi.fn(),
  stop: vi.fn(),
  resume: vi.fn(),
  show: vi.fn(),
});
let dispose: () => void;
beforeEach(() => {
  useProject.setState({ project: null });
  resetRuns();
  useRun.setState({ configs: [app, npm], selectedId: app.id, loaded: true });
  useDebugRunSessions.setState({ sessions: [], serviceSessions: [] });
  setContext("projectOpen", true);
  dispose = activate();
});
afterEach(() => {
  cleanup();
  dispose();
  useProject.setState({ project: null });
  useDebugRunSessions.setState({ sessions: [], serviceSessions: [] });
});

function openUnity() {
  useProject.setState({
    project: {
      root: "/game",
      name: "Game",
      trusted: true,
      isGit: false,
      settings: {} as ProjectInfo["settings"],
      unity: { editorVersion: "6000.0.1f1", projects: [], solutions: [], package: "installed" },
    },
  });
}

it("keeps other configurations available in a Unity project", () => {
  openUnity();
  useRun.setState({ configs: [app, npm], selectedId: app.id, loaded: true });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeEnabled();
  expect(isActionEnabled(getAction("run.run")!)).toBe(true);
  expect(isActionEnabled(getAction("run.chooseConfig")!)).toBe(true);
});

it("attaches when the Unity configuration is debugged", async () => {
  openUnity();
  const unity = { ...config("unity-editor"), name: "Unity Editor", kind: "unity-editor", command: "" };
  useRun.setState({ configs: [unity, app], selectedId: unity.id, loaded: true });
  const attach = vi.fn();
  const unregister = registerAction({ id: "debug.attachUnity", title: "Attach", run: attach });
  try {
    render(<RunWidget />);
    expect(screen.getByRole("button", { name: `'${unity.name}' can only be debugged` })).toBeDisabled();
    await act(async () => {
      await executeAction("run.debug");
    });
    expect(attach).toHaveBeenCalledOnce();
    expect(useRun.getState().configs).toContain(app);
  } finally {
    unregister();
  }
});

/** What runs besides the selection, as the title bar shows it. */
const others = () => document.querySelector<HTMLButtonElement>("[data-run-others]");
const failure = () => document.querySelector<HTMLButtonElement>("[data-run-failure]");
const slot = () => document.querySelector<HTMLButtonElement>("[data-run-slot]");
/** The chooser's name: the configuration, then its kind. */
const shell = (name: string) => `${name} · Shell Script`;

it("stops only the selected configuration among several running sessions, and counts the others", () => {
  useRun.setState({ sessions: [run(app), run(npm, 3)] });
  render(
    <>
      <RunningItem />
      <RunWidget />
    </>,
  );
  expect(screen.getByRole("button", { name: `Rerun '${app.name}'` })).toBeEnabled();
  expect(others()).toHaveTextContent("+1");
  expect(others()).toHaveAccessibleName(`Also running: ${npm.name}`);
  fireEvent.click(screen.getByRole("button", { name: `Stop '${app.name}'` }));
  expect(useRun.getState().sessions.map((s) => !!s.stopped)).toEqual([true, false]);
});

it("shows Stop only with something to stop, before Run and Debug", () => {
  render(<RunWidget />);
  const group = screen.getByRole("group", { name: "Run" });
  const shape = () =>
    within(group)
      .getAllByRole("button")
      .filter((b) => !b.matches("[data-run-chooser], [data-run-slot], [data-run-failure]"))
      .map((b) => b.getAttribute("aria-label")!.split(" ")[0]);
  expect(shape()).toEqual(["Run", "Debug"]);
  for (const [status, first] of [
    ["running", "Stop"],
    ["stopping", "Kill"],
  ] as const) {
    act(() => useRun.setState({ sessions: [{ ...run(app), status }] }));
    expect(shape()).toHaveLength(3);
    expect(shape()[0]).toBe(first);
  }
  for (const status of ["failed", "finished"] as const) {
    act(() => useRun.setState({ sessions: [{ ...run(app), status }] }));
    expect(shape()).toEqual(["Run", "Debug"]);
  }
  act(() => {
    useRun.setState({ sessions: [] });
    useDebugRunSessions.setState({ sessions: [{ ...debug(app), paused: true }] });
  });
  expect(shape()).toEqual(["Stop", "Resume", "Debug"]);
  expect(within(group).getByRole("button", { name: `Debug '${app.name}'` })).toHaveAttribute("aria-pressed", "true");
  expect(slot()).toHaveTextContent("Paused");
});

it("says how the last run ended when it failed, not when it was stopped, and shows its log", () => {
  const ended = { ...run(app), status: "finished" as const, exitCode: 134, endedAt: 2 };
  useRun.setState({ sessions: [ended] });
  render(<RunWidget />);
  expect(slot()).toBeNull();
  expect(screen.getByRole("img", { name: "Failed" })).toBeInTheDocument();
  expect(failure()).toHaveAccessibleName("Exit 134 · Show Log");
  act(() => useRun.setState({ sessions: [{ ...ended, stopped: true }] }));
  // Nothing to act on: the name has the room again.
  expect(slot()).toBeNull();
});

it("says which agent started the selected configuration's process, and keeps Stop", () => {
  const agent = {
    taskId: "t1",
    title: "Check the cache",
    provider: "Claude Code",
    branch: null,
  };
  useRun.setState({ sessions: [run(withAgentStart(app, agent))] });
  render(<RunWidget />);
  expect(
    screen.getByRole("button", { name: `${shell(app.name)} · Started by Claude Code · Check the cache` }),
  ).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Running" }).className).toMatch(/pulse/);
  fireEvent.click(screen.getByRole("button", { name: `Stop '${app.name}'` }));
  expect(useRun.getState().sessions[0]?.stopped).toBe(true);
});

it("names no agent for a process the user started", () => {
  useRun.setState({ sessions: [run(app)] });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: shell(app.name) })).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Running" }).className).not.toMatch(/pulse/);
});

it("offers Run for another instance of a running configuration that allows multiple instances", () => {
  const parallel = { ...app, allowParallel: true };
  useRun.setState({ configs: [parallel, npm], sessions: [run(parallel)] });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeTruthy();
  expect(screen.getByRole("button", { name: `Debug '${app.name}'` })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Rerun/ })).toBeNull();
  expect(screen.getByRole("button", { name: `Stop '${app.name}'` })).toBeTruthy();
});

it("offers Run and Debug for an idle selection; another process stops from the chooser", () => {
  useRun.setState({ sessions: [run(npm)], chooserOpen: true });
  render(
    <>
      <RunWidget />
      <ConfigChooserOverlay />
    </>,
  );
  expect(screen.getAllByRole("button", { name: `Run '${app.name}'` })[0]).toBeEnabled();
  expect(screen.getAllByRole("button", { name: `Debug '${app.name}'` })[0]).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Stop '${npm.name}'` }));
  expect(useRun.getState().sessions[0]?.stopped).toBe(true);
});

it("lists a build running in the Build window with the other processes, with its Stop", () => {
  const stopBuild = vi.fn();
  const unregister = registerAction({ id: "build.stop", title: "Stop Build", run: stopBuild });
  setContext("build.running", true);
  useRun.setState({ chooserOpen: true });
  try {
    render(
      <>
        <RunningItem />
        <ConfigChooserOverlay />
      </>,
    );
    expect(others()).toHaveAccessibleName("Also running: Build");
    fireEvent.click(screen.getByRole("button", { name: "Stop 'Build'" }));
    expect(stopBuild).toHaveBeenCalled();
  } finally {
    setContext("build.running", false);
    unregister();
  }
});

it("stops every process from the chooser's Running header", () => {
  useRun.setState({ sessions: [run(npm), run(config("other"))], chooserOpen: true });
  render(<ConfigChooserOverlay />);
  expect(screen.getByText("Running · 2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop All" }));
  expect(useRun.getState().sessions.map((s) => !!s.stopped)).toEqual([true, true]);
});

it("counts a process with an attached debugger once (#10381)", () => {
  useRun.setState({ sessions: [{ ...run(app), runId: 7 }] });
  useDebugRunSessions.setState({
    sessions: [debug(app)],
    serviceSessions: [
      {
        id: 1,
        config: app,
        startedAt: 2,
        status: "running",
        processId: 7,
        rerun: null,
        stop: async () => {},
        show: () => {},
      },
    ],
  });
  const { result } = renderHook(() => useRunProcesses());
  expect(result.current.map((p) => p.key)).toEqual(["debug:1"]);
});

it("lists a debugged run process once in the stop menu (#10697)", async () => {
  const session = debug(app);
  useRun.setState({ sessions: [{ ...run(app), runId: 7 }, run(npm, 3)] });
  useDebugRunSessions.setState({
    sessions: [session],
    serviceSessions: [
      {
        id: 1,
        config: app,
        startedAt: 2,
        status: "running",
        processId: 7,
        rerun: null,
        stop: async () => {},
        show: () => {},
      },
    ],
  });
  const unregister = registerMenuGroup({
    id: "test.stopDebugMenu",
    menus: ["stopProcess"],
    items: () => [{ label: app.name, run: () => session.stop() }],
  });
  try {
    render(<RunWidget />);
    await executeAction("run.stop");
    const items = useContextMenuStore.getState().menu!.items;
    expect(items.map((i) => ("label" in i ? i.label : i.kind))).toEqual([
      "Stop Process",
      npm.name,
      app.name,
      "separator",
      "Stop All",
    ]);
    (items[2] as { run: () => void }).run();
    expect(session.stop).toHaveBeenCalledOnce();
    expect(useRun.getState().sessions[0]?.stopped).toBeUndefined();
  } finally {
    unregister();
    useContextMenuStore.setState({ menu: null });
  }
});

it("targets the selected debug session while npm runs", async () => {
  const session = debug(app);
  useRun.setState({ sessions: [run(npm, 3)] });
  useDebugRunSessions.setState({ sessions: [session] });
  render(<RunWidget />);
  fireEvent.click(screen.getByRole("button", { name: `Rerun '${app.name}'` }));
  await vi.waitFor(() => expect(session.rerun).toHaveBeenCalledOnce());
  await executeAction("run.run");
  expect(session.rerun).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByRole("button", { name: `Stop '${app.name}'` }));
  expect(session.stop).toHaveBeenCalledOnce();
  expect(useRun.getState().sessions[0]?.stopped).toBeUndefined();
});

it("turns Stop into Kill process while the process is shutting down", () => {
  useRun.setState({ sessions: [{ ...run(app), status: "stopping" }] });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: "Kill process" })).toBeTruthy();
});

it("lists every running process with Stop All for the Stop shortcut, like IDEA", async () => {
  const session = debug(app);
  useRun.setState({ sessions: [run(npm, 3)] });
  useDebugRunSessions.setState({ sessions: [session] });
  const unregister = registerMenuGroup({
    id: "test.stopDebug",
    menus: ["stopProcess"],
    items: () => [{ label: app.name, run: () => session.stop() }],
  });
  try {
    render(<RunWidget />);
    await executeAction("run.stop");
    const items = useContextMenuStore.getState().menu!.items;
    expect(items.map((i) => ("label" in i ? i.label : i.kind))).toEqual([
      "Stop Process",
      npm.name,
      app.name,
      "separator",
      "Stop All",
    ]);
    const stopAll = items.at(-1) as { run: () => void };
    stopAll.run();
    expect(session.stop).toHaveBeenCalledOnce();
    expect(useRun.getState().sessions[0]?.stopped).toBe(true);
  } finally {
    unregister();
  }
});

it("ignores an unrelated debug session for an idle selection", () => {
  useDebugRunSessions.setState({ sessions: [debug(npm)] });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Rerun/ })).toBeNull();
});

it.each([1, 3])("prefers the newest Run or Debug session of the same config (run start %s)", (startedAt) => {
  expect(selectedTarget(app.id, [run(app, startedAt)], [debug(app, 2)])?.debug).toBe(startedAt < 2);
});

it("matches a detected Spring configuration after its object and id are regenerated", () => {
  const detect = () =>
    applicationConfig(
      { className: "com.example.SdCloudOaApplication", spring: true },
      "src/main/java/com/example/SdCloudOaApplication.java",
    );
  const original = detect();
  const regenerated = detect();
  expect(regenerated).not.toBe(original);
  expect(regenerated.id).toBe(original.id);
  expect(selectedTarget(regenerated.id, [run(original), run(npm)], [])?.name).toBe(original.name);
});

it("keeps Stop available during startup and restores Rerun immediately when running", () => {
  useRun.setState({ sessions: [{ ...run(app), status: "starting" }] });
  render(<RunWidget />);
  expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: `Rerun '${app.name}'` })).toBeNull();
  expect(screen.getByRole("button", { name: `Stop '${app.name}'` })).toBeEnabled();
  act(() => useRun.setState({ sessions: [run(app)] }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  expect(screen.getByRole("button", { name: `Stop '${app.name}'` })).toBeEnabled();
  expect(screen.getByRole("button", { name: `Rerun '${app.name}'` })).toBeEnabled();
});

it("stops the selected starting debugger", async () => {
  const session = { ...debug(app), status: "starting" as const };
  useDebugRunSessions.setState({ sessions: [session] });
  render(<RunWidget />);
  expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: `Rerun '${app.name}'` })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Stop '${app.name}'` }));
  await vi.waitFor(() => expect(session.stop).toHaveBeenCalledOnce());
});

it("does not replay startup feedback when selecting an already running configuration", () => {
  useRun.setState({ sessions: [run(app), run(npm)] });
  render(<RunWidget />);
  act(() => useRun.setState({ selectedId: npm.id }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  expect(screen.getByRole("button", { name: `Rerun '${npm.name}'` })).toBeEnabled();
  act(() => useRun.setState({ selectedId: app.id }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
});

it("does not replay startup feedback when selecting an already running debugger", () => {
  useRun.setState({ sessions: [run(app)] });
  useDebugRunSessions.setState({ sessions: [debug(npm)] });
  render(<RunWidget />);
  act(() => useRun.setState({ selectedId: npm.id }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  expect(screen.getByRole("button", { name: `Rerun '${npm.name}'` })).toBeEnabled();
});

it("stops the selected starting process while other Run and Debug sessions remain live", () => {
  const session = debug(npm);
  useRun.setState({ sessions: [{ ...run(app), status: "starting" }, run(npm)] });
  useDebugRunSessions.setState({ sessions: [session] });
  render(<RunWidget />);
  fireEvent.click(screen.getByRole("button", { name: `Stop '${app.name}'` }));
  expect(useRun.getState().sessions.map((s) => !!s.stopped)).toEqual([true, false]);
  expect(session.stop).not.toHaveBeenCalled();
});

it("stops every child of a starting compound, including its starting debugger", async () => {
  const compound = { ...config("compound"), kind: "compound", compound: [app.id, npm.id] };
  const session = { ...debug(npm), status: "starting" as const };
  useRun.setState({
    configs: [app, npm, compound],
    selectedId: compound.id,
    sessions: [{ ...run(app), status: "starting" }],
  });
  useDebugRunSessions.setState({ sessions: [session] });
  render(<RunWidget />);
  expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stop 'compound'" }));
  await vi.waitFor(() => expect(session.stop).toHaveBeenCalledOnce());
  expect(useRun.getState().sessions[0]?.stopped).toBe(true);
});

it("keeps the selected starting session stoppable after switching configurations", () => {
  useRun.setState({ sessions: [{ ...run(app), status: "starting" }, run(npm)] });
  render(<RunWidget />);
  act(() => useRun.setState({ selectedId: npm.id }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  expect(screen.getByRole("button", { name: `Rerun '${npm.name}'` })).toBeEnabled();
  act(() => useRun.setState({ selectedId: app.id }));
  expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: `Stop '${app.name}'` }));
  expect(useRun.getState().sessions.map((s) => !!s.stopped)).toEqual([true, false]);
});

it.each(["failed", "finished"] as const)("clears startup feedback when the launch is %s", (status) => {
  useRun.setState({ sessions: [{ ...run(app), status: "starting" }] });
  render(<RunWidget />);
  act(() => useRun.setState({ sessions: [{ ...run(app), status, endedAt: Date.now() }] }));
  expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeEnabled();
});

it.each(["keyboard", "menu"] as const)("shows feedback for a %s launch and clears it on failure", async (source) => {
  const original = getAction("run.run")!;
  registerAction({ ...original, run: () => useRun.setState({ sessions: [{ ...run(app), status: "starting" }] }) });
  try {
    render(<RunWidget />);
    await act(() => executeActionFrom(source, "run.run"));
    expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Stop '${app.name}'` })).toBeEnabled();
    act(() => useRun.setState({ sessions: [] }));
    expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  } finally {
    registerAction(original);
  }
});

it.each(["run.run", "run.debug"] as const)("clears feedback when %s returns without a session", async (action) => {
  const original = getAction(action)!;
  let finish!: () => void;
  registerAction({
    ...original,
    run: () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  });
  try {
    render(<RunWidget />);
    fireEvent.click(screen.getByRole("button", { name: `${action === "run.run" ? "Run" : "Debug"} '${app.name}'` }));
    expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
    await act(async () => finish());
    expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
    expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeEnabled();
  } finally {
    registerAction(original);
  }
});

it("keeps a debug-only configuration stoppable during attachment", () => {
  const unregister = registerRunConfigType({
    id: "test-remote",
    commandLine: () => null,
    label: "Remote",
    icon: "debug",
    debugOnly: true,
    fields: [],
  });
  const remote = { ...app, kind: "test-remote" };
  try {
    useRun.setState({ configs: [remote], selectedId: remote.id });
    render(<RunWidget />);
    expect(screen.getByRole("button", { name: `'${remote.name}' can only be debugged` })).toBeDisabled();
    act(() => useDebugRunSessions.setState({ sessions: [{ ...debug(remote), status: "starting" }] }));
    expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Stop '${remote.name}'` })).toBeEnabled();
  } finally {
    unregister();
  }
});

it("allows another configuration to launch while the first launch is pending", async () => {
  const original = getAction("run.run")!;
  const finish: (() => void)[] = [];
  registerAction({ ...original, run: () => new Promise<void>((resolve) => finish.push(resolve)) });
  try {
    render(<RunWidget />);
    fireEvent.click(screen.getByRole("button", { name: `Run '${app.name}'` }));
    act(() => useRun.setState({ selectedId: npm.id }));
    fireEvent.click(screen.getByRole("button", { name: `Run '${npm.name}'` }));
    expect(finish).toHaveLength(2);
    expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
    await act(async () => finish[0]!());
    expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
    await act(async () => finish[1]!());
    expect(screen.queryByRole("status", { name: "Starting…" })).toBeNull();
  } finally {
    await act(async () => finish.forEach((resolve) => resolve()));
    registerAction(original);
  }
});

/** The app of `c` as the run feature tracks it, at `url`. */
const webApp = (c: RunConfig, url: string, answered = true) => ({
  [c.id]: { sessionId: c.id, configId: c.id, place: null, name: c.name, startedAt: 1, url, answered },
});
const SWITCH = "Click to switch run configuration";

it("lists the running processes above the configurations, with each app's address", async () => {
  const open = vi.fn();
  const unregister = registerAction({ id: "browser.openUrl", title: "Open URL", run: ({ arg }) => open(arg) });
  const tests = { ...config("Integration tests"), isTest: true };
  useRun.setState({
    configs: [app, npm, tests],
    sessions: [run(app, 1), run(tests, 2)],
    selectedId: npm.id,
    chooserOpen: true,
  });
  useWebApps.setState({ apps: webApp(app, "https://localhost:57293/swagger") });
  try {
    render(
      <>
        <RunningItem />
        <ConfigChooserOverlay />
      </>,
    );
    expect(others()).toHaveTextContent("+2");
    const rows = screen.getAllByRole("option").map((o) => o.textContent);
    expect(rows[0]).toContain(app.name);
    expect(rows[0]).toContain(":57293");
    expect(rows[1]).toContain("Integration tests");
    // Once each: a running configuration is not repeated below.
    expect(rows.filter((t) => t?.startsWith(app.name))).toHaveLength(1);
    expect(rows.some((t) => t?.startsWith(npm.name))).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "More Actions" })[0]!);
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "After launch, open the URL in",
      "Show Log",
      "Edit…",
      "Pin",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Open localhost:57293" }));
    await vi.waitFor(() =>
      expect(open).toHaveBeenCalledWith({
        url: "https://localhost:57293/swagger",
        reuse: true,
        source: "run",
        runConfigId: app.id,
      }),
    );
    expect(useRun.getState().chooserOpen).toBe(false);
  } finally {
    unregister();
    act(() => useWebApps.setState({ apps: {} }));
  }
});

it("opens the selected configuration's app from its port once it answers", async () => {
  const open = vi.fn();
  const unregister = registerAction({ id: "browser.openUrl", title: "Open URL", run: ({ arg }) => open(arg) });
  useRun.setState({ sessions: [run(app)] });
  try {
    render(<RunWidget />);
    expect(slot()).toBeNull();
    // Nothing to open until the app answers.
    act(() => useWebApps.setState({ apps: webApp(app, "http://localhost:3001/", false) }));
    expect(slot()).toBeNull();
    act(() => useWebApps.setState({ apps: webApp(app, "http://localhost:3001/") }));
    expect(slot()).toHaveTextContent(":3001");
    const chooser = screen.getByRole("button", { name: `${app.name} server, running on localhost:3001. ${SWITCH}` });
    fireEvent.click(screen.getByRole("button", { name: "Open localhost:3001 in a new tab" }));
    await vi.waitFor(() =>
      expect(open).toHaveBeenCalledWith({ url: "http://localhost:3001/", reuse: false, focus: true, source: "user" }),
    );
    // A click within 250ms of the last test's chooser closing would count as closing it.
    await new Promise((resolve) => setTimeout(resolve, 260));
    fireEvent.click(chooser);
    await vi.waitFor(() => expect(useRun.getState().chooserOpen).toBe(true));
    expect(useRun.getState().chooserMode).toBe("select");
  } finally {
    unregister();
    act(() => useWebApps.setState({ apps: {} }));
  }
});

it("says which checkout the server runs in", () => {
  useProject.setState({
    project: {
      root: "/work/harden-login",
      name: "storefront",
      trusted: true,
      isGit: true,
      settings: {} as ProjectInfo["settings"],
    },
  });
  useRun.setState({ configs: [app, npm], selectedId: app.id, loaded: true, sessions: [run(app)] });
  render(<RunWidget />);
  act(() => useWebApps.setState({ apps: webApp(app, "http://localhost:3001/") }));
  const name = `${app.name} server, running in harden-login on localhost:3001. ${SWITCH}`;
  expect(screen.getByRole("button", { name })).toBeTruthy();
  act(() => useWebApps.setState({ apps: {} }));
});

it("keeps a server's port for the tooltip until it runs, and its start for the mark", () => {
  const api: RunConfig = {
    ...config("Storefront API"),
    kind: "dotnet",
    params: { launchProfile: "http", profiles: JSON.stringify({ http: { applicationUrl: "http://localhost:5080" } }) },
  };
  useRun.setState({ configs: [api, npm], selectedId: api.id, loaded: true });
  render(<RunWidget />);
  expect(screen.getByRole("button", { name: `${api.name} server on localhost:5080. ${SWITCH}` })).toBeTruthy();
  expect(slot()).toBeNull();
  expect(screen.getByRole("button", { name: `Run '${api.name}'` })).toBeEnabled();
  act(() => useDebugRunSessions.setState({ sessions: [{ ...debug(api), status: "starting" }] }));
  expect(slot()).toBeNull();
  expect(screen.getByRole("status", { name: "Starting…" })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: `${api.name} server on localhost:5080. ${SWITCH} · Starting…` }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: `Stop '${api.name}'` })).toBeEnabled();
});

it("brings whatever starts to the top, flashes once, and gives the selection back when it ends", () => {
  render(<RunWidget />);
  const group = screen.getByRole("group", { name: "Run" });
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeEnabled();
  expect(group.querySelector("[class*=flash]")).toBeNull();
  // npm started from elsewhere (the gutter, a test, an agent): it comes to the top.
  act(() => useRun.setState({ sessions: [{ ...run(npm), status: "starting" }] }));
  expect(screen.getByRole("button", { name: `Stop '${npm.name}'` })).toBeEnabled();
  expect(group.querySelector("[class*=flash]")).not.toBeNull();
  expect(useRun.getState().selectedId).toBe(app.id);
  act(() => useRun.setState({ sessions: [run(npm)] }));
  expect(screen.getByRole("button", { name: `Rerun '${npm.name}'` })).toBeEnabled();
  act(() => useRun.setState({ sessions: [{ ...run(npm), status: "finished", endedAt: 2 }] }));
  expect(screen.getByRole("button", { name: `Run '${app.name}'` })).toBeEnabled();
});

it("brings what an agent starts to the top, and back to the newest process still running", () => {
  const agent = { taskId: "t1", title: "Check the cache", provider: "Claude Code", branch: null };
  render(<RunWidget />);
  const byAgent = run(withAgentStart(npm, agent), 5);
  act(() => useRun.setState({ sessions: [{ ...byAgent, status: "starting" }] }));
  expect(screen.getByRole("button", { name: `Stop '${npm.name}'` })).toBeEnabled();
  expect(useRun.getState().topTurn).toBe(1);
  // One of the person's comes over it and ends: the agent's is the newest that still runs.
  act(() => useRun.setState({ sessions: [byAgent, { ...run(app, 9), status: "starting" }] }));
  expect(screen.getByRole("button", { name: `Stop '${app.name}'` })).toBeEnabled();
  act(() => useRun.setState({ sessions: [byAgent] }));
  expect(screen.getByRole("button", { name: `Stop '${npm.name}'` })).toBeEnabled();
});

it("puts a running one on top from the chooser without restarting it, and keeps the selection", () => {
  useRun.setState({ sessions: [run(app), run(npm, 3)], chooserOpen: true });
  render(
    <>
      <RunningItem />
      <RunWidget />
      <ConfigChooserOverlay />
    </>,
  );
  expect(others()).toHaveAccessibleName(`Also running: ${npm.name}`);
  fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent?.startsWith(npm.name))!);
  expect(useRun.getState().sessions.every((s) => s.status === "running" && !s.stopped)).toBe(true);
  expect(useRun.getState().selectedId).toBe(app.id);
  expect(screen.getByRole("button", { name: `Rerun '${npm.name}'` })).toBeEnabled();
  expect(others()).toHaveAccessibleName(`Also running: ${app.name}`);
  // Stop acts on the one on top.
  fireEvent.click(screen.getByRole("button", { name: `Stop '${npm.name}'` }));
  expect(useRun.getState().sessions.map((s) => !!s.stopped)).toEqual([false, true]);
});

it("lets the next running one take the place of the one on top when it stops", () => {
  const live = [
    { key: "run:1", configId: app.id, startedAt: 1 },
    { key: "run:2", configId: npm.id, startedAt: 3 },
  ];
  const configs = [app, npm, config("docs")];
  expect(shownConfigId(null, "docs", configs, live)).toBe("docs");
  expect(shownConfigId(app.id, "docs", configs, live)).toBe(app.id);
  // The one on top stopped: the newest still running.
  expect(shownConfigId("gone", "docs", configs, live)).toBe(npm.id);
  // Nothing runs: the selection comes back.
  expect(shownConfigId(app.id, "docs", configs, [])).toBe("docs");
  // One that failed stays on top with its exit code, even while others run.
  expect(shownConfigId("docs", "docs", configs, live, new Set(["docs"]))).toBe("docs");
  expect(shownConfigId(app.id, null, configs, [], new Set([app.id]))).toBe(app.id);
});

it("keeps a compound on top while its children start, and selecting brings the selection back", () => {
  const compound = { ...config("compound"), kind: "compound", compound: [app.id, npm.id] };
  const docs = config("docs");
  useRun.setState({ configs: [app, npm, docs, compound], selectedId: compound.id });
  act(() => useRun.setState({ sessions: [{ ...run(app), status: "starting" }] }));
  expect(useRun.getState().topId).toBeNull();
  act(() => putOnTop(docs.id));
  expect(useRun.getState().topId).toBe(docs.id);
  act(() => useRun.setState({ selectedId: app.id }));
  expect(useRun.getState().topId).toBeNull();
});

it("goes on without the debugger when there is none, and says so without asking for anything", async () => {
  const notify = vi.fn();
  provideNotificationService({ notify });
  await executeAction("run.debug", "widget");
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "info", title: "Debugger is not available" }));
});

describe("in a project with a factory", () => {
  const ROOT = "/w/orders";
  const LATE = "/w/orders.worktrees/ORD-733";
  const MENU = "/w/orders.worktrees/ORD-741";
  const api: RunConfig = { ...config("api"), name: "Orders API" };
  const web: RunConfig = { ...config("web"), name: "Shop Web" };
  const you: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };
  const tester: RunOwner = { ...you, kind: "member", name: "Tester", role: "tester", task: 52 };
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
  const places = [place(null, ROOT, "orders"), place(52, LATE, "ORD-733"), place(45, MENU, "ORD-741")];
  const openTab = (tab: string) => publishWorkPlaces({ factory: true, tab, places });
  const at = (c: RunConfig, root: string, over: Partial<RunSession> = {}): RunSession => ({
    ...run(c, Date.now() - 12 * 60_000),
    id: `${root}:${c.id}`,
    runId: root.length * 10 + c.id.length,
    root,
    owner: you,
    ...over,
  });
  const host = (over: Partial<RunInfo>): RunInfo => ({
    id: 99,
    configId: api.id,
    name: api.name,
    pid: null,
    running: true,
    pty: false,
    ...over,
  });
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const phase = () => document.querySelector("[data-run-control]")!.getAttribute("data-run-phase");
  const show = () =>
    render(
      <>
        <RunningItem />
        <RunWidget />
      </>,
    );
  const notify = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    notify.mockClear();
    provideNotificationService({ notify });
    act(() => {
      useProject.setState({
        project: { root: ROOT, name: "orders", trusted: true, isGit: true, settings: {} as ProjectInfo["settings"] },
      });
      useRun.setState({ configs: [api, web], selectedId: api.id, loaded: true });
      openTab("task:52");
    });
  });
  afterEach(() => {
    act(() => {
      publishWorkPlaces({ factory: false, tab: null, places: [] });
      useHostRuns.setState({ runs: [] });
      usePendingLaunches.setState({ pending: [] });
    });
    localStorage.clear();
  });

  it("says what runs in the place of the tab, and whose it is", () => {
    act(() => useRun.setState({ sessions: [at(api, LATE, { owner: tester, port: 5002 })] }));
    show();
    expect(button("Orders API in ORD-733, started by the Tester 12 min ago")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Tester" })).toBeInTheDocument();
    expect(slot()).toHaveTextContent(":5002");
    expect(slot()).toHaveAccessibleName("Open localhost:5002 in the Browser");
    expect(button("Rerun Orders API in ORD-733")).toBeEnabled();
    fireEvent.click(button("Stop Orders API in ORD-733, the Tester is told"));
    expect(useRun.getState().sessions[0]?.stopped).toBe(true);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Orders API in ORD-733 is stopped. The Tester is told." }),
    );
    // Another tab, another place: nothing runs there.
    act(() => openTab("project"));
    expect(button("Orders API in orders")).toBeInTheDocument();
    expect(button("Run Orders API in orders")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(slot()).toBeNull();
  });

  it("says it as well when the shortcut or the console stops an agent's run", async () => {
    const told = "Orders API in ORD-733 is stopped. The Tester is told.";
    const titles = () => notify.mock.calls.map(([n]) => n.title as string).filter((title) => title === told);
    const start = () => act(() => useRun.setState({ sessions: [at(api, LATE, { owner: tester })] }));
    start();
    await act(() => executeAction("run.stop"));
    expect(titles()).toHaveLength(1);
    notify.mockClear();

    const { SessionPanel } = await import("./RunView");
    const { openSampleConsoleSession } = await import("./store");
    // A tab with a console; what it runs is the Tester's.
    act(() => {
      const id = openSampleConsoleSession("long");
      useRun.setState((s) => ({
        sessions: s.sessions.filter((x) => x.id === id).map((x) => ({ ...at(api, LATE, { owner: tester }), id: x.id })),
      }));
    });
    render(<SessionPanel session={useRun.getState().sessions[0]!} showLifecycle />);
    fireEvent.click(button("Stop"));
    expect(titles()).toHaveLength(1);
    expect(useRun.getState().sessions[0]?.stopped).toBe(true);
  });

  it("follows a run that changes hands", () => {
    act(() => useRun.setState({ sessions: [at(api, LATE, { owner: tester })] }));
    show();
    const taken = { ...tester, kind: "you" as const, name: "", startedBy: "Tester", taken: true };
    act(() => followSessions([host({ id: at(api, LATE).runId!, root: LATE, owner: taken, port: 5002 })]));
    expect(button("Orders API in ORD-733, yours, started by the Tester 12 min ago")).toBeInTheDocument();
    expect(button("Stop Orders API in ORD-733")).toBeEnabled();
    expect(slot()).toHaveTextContent(":5002");
    act(() => followSessions([host({ id: at(api, LATE).runId!, root: LATE, owner: tester, port: 5002 })]));
    expect(button("Orders API in ORD-733, started by the Tester 12 min ago")).toBeInTheDocument();
  });

  it("stays when an agent starts something, and goes to what the person starts elsewhere", () => {
    show();
    act(() => useRun.setState({ sessions: [at(web, LATE, { owner: tester, status: "starting" })] }));
    expect(button("Run Orders API in ORD-733")).toBeEnabled();
    expect(useRun.getState().topTurn).toBe(0);
    act(() => useRun.setState((s) => ({ sessions: [...s.sessions, at(web, MENU, { status: "starting" })] })));
    expect(button("Stop Shop Web in ORD-741")).toBeEnabled();
    expect(useRun.getState().topTurn).toBe(1);
    // It is over: the place of the tab again.
    act(() => useRun.setState((s) => ({ sessions: s.sessions.slice(0, 1) })));
    expect(button("Run Orders API in ORD-733")).toBeEnabled();
  });

  it("names the place of a run that is not of the place beside it, and no other", () => {
    const words = () => document.querySelector("[data-run-chooser]")!.textContent;
    const key = () => document.querySelector("[data-run-elsewhere]");
    act(() => useRun.setState({ sessions: [at(api, LATE), at(web, MENU), at(web, ROOT)] }));
    show();
    expect(words()).toBe("Orders API");
    act(() => putOnTop(web.id, { at: MENU }));
    expect(words()).toBe("ORD-741Shop Web");
    // The key is no label: the title bar cuts names, never this.
    expect(key()!.closest("[data-toolbar-label]")).toBeNull();
    act(() => putOnTop(web.id, { at: null }));
    expect(words()).toBe("ordersShop Web");
    // The tab goes to where it runs: the place beside it says it.
    act(() => openTab("project"));
    expect(key()).toBeNull();
  });

  it("names what runs also while its configuration is not in the list", () => {
    act(() => useRun.setState({ configs: [], sessions: [at(api, LATE, { port: 5002 })] }));
    show();
    expect(document.querySelector("[data-run-chooser]")).toHaveTextContent("Orders API");
    expect(button("Orders API in ORD-733, started by you 12 min ago")).toBeInTheDocument();
  });

  it("opens the app of the run in this place, never the project's", () => {
    const served = (id: string, root: string | null, url: string) => ({
      [id]: { sessionId: id, configId: api.id, place: root, name: api.name, startedAt: 1, url, answered: true },
    });
    act(() => {
      useRun.setState({ sessions: [at(api, ROOT), at(api, LATE)] });
      useWebApps.setState({ apps: served(`${ROOT}:api`, null, "http://localhost:5000/") });
    });
    show();
    expect(slot()).toBeNull();
    act(() =>
      useWebApps.setState((s) => ({ apps: { ...s.apps, ...served(`${LATE}:api`, LATE, "http://localhost:5002/") } })),
    );
    expect(slot()).toHaveTextContent(":5002");
    expect(slot()).toHaveAccessibleName("Open localhost:5002 in the Browser");
    act(() => useWebApps.setState({ apps: {} }));
  });

  it("counts what runs elsewhere, without builds and starts that wait", () => {
    act(() => {
      useRun.setState({
        sessions: [
          at(api, LATE, { owner: tester }),
          at(api, ROOT, { startedAt: 1 }),
          at(web, MENU, { startedAt: 2 }),
          at(web, ROOT, { runId: null, status: "starting", owner: tester }),
        ],
      });
      useHostRuns.setState({ runs: [host({ configId: web.id, name: web.name, running: false, root: ROOT })] });
      setContext("build.running", true);
    });
    show();
    expect(others()).toHaveTextContent("+2");
    expect(others()).toHaveAccessibleName("Also running: Orders API in orders, Shop Web in ORD-741");
    act(() => setContext("build.running", false));
  });

  it("shows a start that waits for memory, and gives it up", () => {
    act(() => {
      useRun.setState({ sessions: [at(api, LATE, { runId: null, status: "starting" })] });
      useHostRuns.setState({ runs: [host({ running: false, root: LATE, owner: you })] });
    });
    show();
    expect(phase()).toBe("waiting");
    expect(button("Orders API in ORD-733, waits for memory")).toBeInTheDocument();
    expect(slot()).toHaveTextContent("Waits");
    expect(button("Run Orders API in ORD-733")).toBeDisabled();
    expect(button("Debug Orders API in ORD-733")).toBeDisabled();
    fireEvent.click(button("Do Not Start Orders API"));
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Orders API will not start." }));
  });

  it("stops the build a launch waits for, in the place it is for", async () => {
    const stop = vi.fn();
    const off = registerAction({ id: "build.stop", title: "Stop Build", run: ({ arg }) => void stop(arg) });
    try {
      act(() =>
        usePendingLaunches.setState({ pending: [{ configId: api.id, debug: false, place: LATE, builds: true }] }),
      );
      show();
      expect(button("Orders API in ORD-733, starts when it is built")).toBeInTheDocument();
      expect(button("Run Orders API in ORD-733")).toBeDisabled();
      fireEvent.click(button("Stop the build"));
      await vi.waitFor(() => expect(stop).toHaveBeenCalledWith({ place: LATE }));
    } finally {
      off();
    }
  });

  it("remembers what was chosen in each place", () => {
    show();
    act(() => selectConfig(web.id));
    expect(button("Run Shop Web in ORD-733")).toBeEnabled();
    act(() => openTab("project"));
    expect(button("Run Orders API in orders")).toBeEnabled();
    act(() => openTab("task:52"));
    expect(button("Run Shop Web in ORD-733")).toBeEnabled();
    // A place without a choice of its own goes along with the project.
    act(() => openTab("task:45"));
    expect(button("Run Orders API in ORD-741")).toBeEnabled();
  });

  it("shows a run no tab here has, and lists it once", () => {
    act(() => useHostRuns.setState({ runs: [host({ root: LATE, owner: tester, port: 5002, startedMs: Date.now() })] }));
    show();
    expect(button("Orders API in ORD-733, started by the Tester just now")).toBeInTheDocument();
    expect(renderHook(() => useRunProcesses()).result.current.map((p) => p.key)).toEqual(["away:99"]);
    act(() => useRun.setState({ sessions: [at(api, LATE, { runId: 99, owner: tester })] }));
    expect(renderHook(() => useRunProcesses()).result.current.map((p) => p.key)).toEqual([`run:${LATE}:api`]);
  });
});
