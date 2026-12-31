import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => false,
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((m: unknown) => void) | null = null;
  },
}));

const tests = vi.hoisted(() => ({ counts: null as { done: number; failed: number; total: number } | null }));
vi.mock("./ProcessRow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ProcessRow")>()),
  useTestCounts: () => tests.counts,
}));

import { registerAction } from "@/platform/actions";
import { commands, type RunConfig, type RunOwner } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  provideToolWindowService,
  registerRunExecutor,
  publishWorkPlaces,
  registerPlaceItems,
  useDebugRunSessions,
  type WorkPlace,
} from "@/workbench/contributions";
import { ConfigChooserOverlay } from "./ConfigChooser";
import { useHostRuns } from "./places";
import { RunningItem } from "./RunningItem";
import { RunWidget } from "./RunWidget";
import { resetRuns, useRun, type RunSession } from "./store";
import { currentShownRun } from "./top";

const config = (id: string, name: string): RunConfig => ({
  id,
  name,
  kind: "npm",
  command: "run",
  args: [],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
});
const server = config("npm:server", "server");
const worker = config("npm:worker", "worker");
const idle = config("npm:idle", "idle");

const rerun = vi.fn();
const stop = vi.fn();
beforeEach(() => {
  resetRuns();
  const session = { id: "s1", config: server, runId: null, status: "running", startedAt: 1 } as RunSession;
  useRun.setState({
    configs: [server, worker, idle],
    loaded: true,
    selectedId: server.id,
    sessions: [session],
    chooserOpen: true,
  });
  useDebugRunSessions.setState({
    sessions: [
      {
        id: 7,
        configId: worker.id,
        name: "worker",
        startedAt: 2,
        paused: false,
        rerun,
        stop,
        resume: () => {},
        show: () => {},
      },
    ],
  });
});
afterEach(() => {
  cleanup();
  useDebugRunSessions.setState({ sessions: [] });
  rerun.mockReset();
  stop.mockReset();
});

const row = (name: string) => screen.getByRole("option", { name: new RegExp(`^(Running)?\\s*${name}`) });

it("lists running and debugged configurations first, once each", () => {
  render(<ConfigChooserOverlay />);
  const marked = (name: string) => !!row(name).querySelector("[data-phase='running']");
  expect([marked("server"), marked("worker"), marked("idle")]).toEqual([true, true, false]);
  expect(screen.getAllByRole("option").map((o) => /^[a-z]+/.exec(o.textContent ?? "")?.[0])).toEqual([
    "server",
    "worker",
    "idle",
    undefined,
    undefined,
  ]);
});

it("offers Rerun and Stop for a running configuration instead of Run and Debug", () => {
  render(<ConfigChooserOverlay />);
  fireEvent.pointerMove(row("worker"));
  expect(screen.queryByRole("button", { name: "Run 'worker'" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop 'worker'" }));
  expect(stop).toHaveBeenCalledOnce();
  expect(useRun.getState().chooserOpen).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Rerun 'worker'" }));
  expect(rerun).toHaveBeenCalledOnce();
  expect(useRun.getState().chooserOpen).toBe(false);
});

it("still offers another instance of a running configuration that allows several", () => {
  useRun.setState({ configs: [{ ...server, allowParallel: true }, worker, idle] });
  render(<ConfigChooserOverlay />);
  expect(screen.getAllByRole("option", { name: /server/ })).toHaveLength(2);
});

it("puts a running configuration on top with Enter, and filters processes with the search", () => {
  const selected = useRun.getState().selectedId;
  render(<ConfigChooserOverlay />);
  const search = screen.getByLabelText("Search configurations");
  fireEvent.change(search, { target: { value: "work" } });
  expect(screen.queryByRole("option", { name: /server/ })).not.toBeInTheDocument();
  fireEvent.keyDown(search, { key: "Enter" });
  // On top, as it runs; the selection stays for the next run.
  expect(useRun.getState().topId).toBe(worker.id);
  expect(useRun.getState().selectedId).toBe(selected);
});

describe.each(["run", "debug"] as const)("opened to %s", (chooserMode) => {
  it("only shows what runs, as often as it is chosen", () => {
    const again = vi.fn();
    const off = registerAction({ id: "run.debug", title: "Debug", run: again });
    for (let i = 0; i < 3; i++) {
      act(() => useRun.setState({ chooserOpen: true, chooserMode }));
      const { unmount } = render(<ConfigChooserOverlay />);
      const field = screen.getByLabelText("Search configurations");
      fireEvent.change(field, { target: { value: "work" } });
      expect(screen.getByText("Enter shows this run, → opens its actions")).toBeInTheDocument();
      if (i < 2) fireEvent.keyDown(field, { key: "Enter" });
      else fireEvent.click(row("worker"));
      expect(useRun.getState()).toMatchObject({ topId: worker.id, chooserOpen: false });
      unmount();
    }
    expect(rerun).not.toHaveBeenCalled();
    expect(again).not.toHaveBeenCalled();
    off();
  });
});

it("keeps Run and Debug for a configuration that isn't running", () => {
  render(<ConfigChooserOverlay />);
  // Away from where the pointer rested at an earlier test's key press, which hovering ignores.
  fireEvent.pointerMove(row("idle"), { clientX: 10, clientY: 10 });
  expect(screen.getByRole("button", { name: "Run 'idle'" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop 'idle'" })).not.toBeInTheDocument();
});

describe("with a factory", () => {
  const PROJECT = "/dev/orders";
  const TREE = `${PROJECT}.worktrees/ORD-733`;
  const here: WorkPlace = {
    id: "task:52",
    root: TREE,
    ref: "ORD-733",
    title: "Refuse orders after closing",
    branch: "fix/ORD-733",
    task: 52,
    isProject: false,
    order: 1,
  };
  const project: WorkPlace = {
    id: "project",
    root: PROJECT,
    ref: "orders",
    title: "orders",
    branch: "main",
    task: null,
    isProject: true,
    order: 0,
  };
  const api = config("dotnet:api", "Orders API");
  const web = config("npm:web", "Shop Web");
  const tester: RunOwner = { kind: "member", name: "Tester", role: "tester", task: 52, startedBy: null, taken: false };
  const you: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };
  const minutes = (n: number) => Date.now() - n * 60_000;
  const run = (id: string, of: RunConfig, root: string, owner: RunOwner, startedAt: number, port?: number) =>
    ({ id, config: of, runId: Number(id.slice(1)), status: "running", startedAt, root, owner, port }) as RunSession;
  let offs: (() => void)[] = [];
  const done = vi.fn();
  const notify = vi.fn();
  const action = (id: string) => offs.push(registerAction({ id, title: id, run: ({ arg }) => done(id, arg) }));

  beforeEach(() => {
    done.mockReset();
    notify.mockReset();
    provideNotificationService({ notify });
    useHostRuns.setState({ runs: [] });
    offs = [];
    useProject.setState({ project: { root: PROJECT, name: "orders" } as never });
    publishWorkPlaces({ factory: true, tab: here.id, places: [project, here] });
    useDebugRunSessions.setState({ sessions: [] });
    useRun.setState({
      configs: [api, web],
      selectedId: api.id,
      sessions: [
        run("s1", web, PROJECT, you, minutes(1)),
        run("s2", api, PROJECT, you, minutes(48), 5000),
        run("s3", api, TREE, tester, minutes(12), 5002),
      ],
    });
  });
  afterEach(() => {
    offs.forEach((off) => off());
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    useProject.setState({ project: null });
  });

  const runs = () => within(screen.getByRole("listbox", { name: /^Running/ })).getAllByRole("option");
  const search = () => screen.getByLabelText("Search configurations and runs");

  it("lists the runs of this place first, then the newest, with place, port and time", () => {
    render(<ConfigChooserOverlay />);
    expect(runs().map((r) => r.textContent)).toEqual([
      "ORD-733Orders API:500212 min",
      "mainShop Web1 min",
      "mainOrders API:500048 min",
    ]);
    expect(within(runs()[0]!).getByRole("img", { name: "Tester" })).toBeInTheDocument();
    expect(screen.getByText("Start in ORD-733")).toBeInTheDocument();
    // What runs can be started here all the same.
    const list = within(screen.getByRole("listbox", { name: "Configurations" }));
    expect(list.getByRole("option", { name: /^Orders API/ })).toBeInTheDocument();
  });

  it("says how far a test run is, and how many failed", () => {
    const suite = { ...config("dotnet:tests", "Order Tests"), isTest: true };
    tests.counts = { done: 14, failed: 1, total: 61 };
    useRun.setState({ sessions: [run("s4", suite, TREE, tester, minutes(1))] });
    render(<ConfigChooserOverlay />);
    expect(runs()[0]).toHaveTextContent("14 of 61");
    expect(runs()[0]).toHaveTextContent("1 failed");
    tests.counts = null;
  });

  it("stops all of yours and leaves the agents' alone", () => {
    const stopped = vi.spyOn(commands, "runStop").mockResolvedValue({ status: "ok", data: null });
    render(<ConfigChooserOverlay />);
    fireEvent.click(screen.getByRole("button", { name: "Stop All of Yours" }));
    expect(stopped.mock.calls.map(([id]) => id).sort()).toEqual([1, 2]);
    expect(notify.mock.calls.map(([n]) => n.title)).toEqual(["2 of yours are stopped. The team's go on."]);
    stopped.mockRestore();
  });

  it("finds runs by their place, and says when nothing has a name", () => {
    render(<ConfigChooserOverlay />);
    fireEvent.change(search(), { target: { value: "ord-733" } });
    expect(runs()).toHaveLength(1);
    fireEvent.change(search(), { target: { value: "zzz" } });
    expect(screen.queryByRole("listbox", { name: /^Running/ })).not.toBeInTheDocument();
    expect(screen.getByText("Nothing has this name")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Edit Configurations/ })).toBeInTheDocument();
  });

  it("shows a run with its console on Enter", () => {
    const show = vi.fn();
    provideToolWindowService({ show } as never);
    render(<ConfigChooserOverlay />);
    fireEvent.keyDown(search(), { key: "Home" });
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(useRun.getState()).toMatchObject({ activeSession: "s3", topId: api.id, chooserOpen: false });
    expect(show).toHaveBeenCalledWith("run", true);
  });

  it.each(["run", "debug"] as const)("never starts a run again when it is chosen in the %s chooser", (chooserMode) => {
    const show = vi.fn();
    provideToolWindowService({ show } as never);
    const started = ["runStart", "runStop"] as const;
    const spies = started.map((name) =>
      vi.spyOn(commands, name).mockResolvedValue({ status: "ok", data: null } as never),
    );
    for (const id of ["run.run", "run.debug"]) action(id);
    for (const at of [0, 2, 0]) {
      act(() => useRun.setState({ chooserOpen: true, chooserMode }));
      const { unmount } = render(<ConfigChooserOverlay />);
      fireEvent.keyDown(search(), { key: "Home" });
      for (let i = 0; i < at; i++) fireEvent.keyDown(search(), { key: "ArrowDown" });
      fireEvent.keyDown(search(), { key: "Enter" });
      // The Run window follows the choice.
      expect(useRun.getState()).toMatchObject({ activeSession: at ? "s2" : "s3", chooserOpen: false });
      unmount();
    }
    expect(show).toHaveBeenCalledTimes(3);
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    expect(done).not.toHaveBeenCalled();
    expect(useRun.getState().sessions).toHaveLength(3);
  });

  it("puts the run that is clicked in the title bar, in its own place", () => {
    provideToolWindowService({ show: vi.fn() } as never);
    useRun.setState({ place: TREE });
    render(<ConfigChooserOverlay />);
    fireEvent.click(runs()[2]!);
    // The same configuration runs in ORD-733 too: Stop is about the project's now.
    expect(useRun.getState()).toMatchObject({ topId: api.id, topPlace: null, activeSession: "s2" });
    expect(currentShownRun()).toEqual({ id: api.id, place: null, run: "run:s2" });
  });

  it("opens on the first run from the count beside the run control", () => {
    useRun.setState({ chooserAtRuns: true });
    render(<ConfigChooserOverlay />);
    expect(runs()[0]).toHaveAttribute("aria-selected", "true");
  });

  it("names the place and who is told on Stop, and says it once", () => {
    const stopped = vi.spyOn(commands, "runStop").mockResolvedValue({ status: "ok", data: null });
    render(<ConfigChooserOverlay />);
    expect(within(runs()[2]!).getByRole("button", { name: "Stop Orders API in orders" })).toBeInTheDocument();
    fireEvent.click(within(runs()[0]!).getByRole("button", { name: "Stop Orders API in ORD-733, the Tester is told" }));
    expect(stopped).toHaveBeenCalledExactlyOnceWith(3);
    expect(notify.mock.calls.map(([n]) => n.title)).toEqual(["Orders API in ORD-733 is stopped. The Tester is told."]);
    stopped.mockRestore();
  });

  it("puts the clicked one of two runs of a configuration in the title bar, and Stop stops that one", () => {
    const stopped = vi.spyOn(commands, "runStop").mockResolvedValue({ status: "ok", data: null });
    provideToolWindowService({ show: vi.fn() } as never);
    const twice = { ...api, allowParallel: true };
    useRun.setState({
      configs: [twice, web],
      place: TREE,
      sessions: [run("s1", twice, TREE, you, minutes(30), 5001), run("s2", twice, TREE, you, minutes(5), 5002)],
    });
    render(
      <>
        <RunningItem />
        <RunWidget />
        <ConfigChooserOverlay />
      </>,
    );
    const bar = () => screen.getByRole("group", { name: "Run" });
    // Nothing was picked: the newest.
    expect(within(bar()).getByRole("button", { name: /started by you 5 min ago/ })).toBeInTheDocument();
    fireEvent.click(runs()[1]!);
    expect(within(bar()).getByRole("button", { name: /started by you 30 min ago/ })).toBeInTheDocument();
    expect(within(bar()).getByText(":5001")).toBeInTheDocument();
    // The other one is counted beside it.
    expect(screen.getByText("+1")).toBeInTheDocument();
    fireEvent.click(within(bar()).getByRole("button", { name: "Stop Orders API in ORD-733" }));
    expect(stopped).toHaveBeenCalledExactlyOnceWith(1);
    // Once it is gone the other one is shown.
    act(() => useRun.setState((s) => ({ sessions: s.sessions.filter((x) => x.id !== "s1") })));
    expect(within(bar()).getByRole("button", { name: /started by you 5 min ago/ })).toBeInTheDocument();
    stopped.mockRestore();
  });

  it.each(["Show Console", "Take Over"])("gives a run of another window its tab before %s", async (what) => {
    const show = vi.fn();
    provideToolWindowService({ show } as never);
    const ok = (data: unknown) => ({ status: "ok", data }) as never;
    const take = vi.spyOn(commands, "runTakeOver").mockResolvedValue(ok({ owner: { ...you, taken: true } }));
    const host = {
      id: 9,
      configId: web.id,
      name: web.name,
      pid: 1,
      running: true,
      pty: false,
      root: TREE,
      owner: tester,
      startedMs: minutes(0),
    };
    useHostRuns.setState({ runs: [host] });
    const attach = vi
      .spyOn(commands, "runAttach")
      .mockResolvedValue({ status: "ok", data: { info: host, config: web, buffered: [] } } as never);
    render(<ConfigChooserOverlay />);
    fireEvent.keyDown(search(), { key: "Home" });
    fireEvent.keyDown(search(), { key: "ArrowRight" });
    const menu = screen.getAllByRole("menuitem").map((el) => el.textContent);
    expect(menu).toEqual(expect.arrayContaining(["Show Console", "Rerun", "Take Over", "Stop"]));
    fireEvent.click(screen.getByRole("menuitem", { name: what }));
    const tabs = () => useRun.getState().sessions.filter((s) => s.config.id === web.id && s.root === TREE);
    if (what === "Show Console") {
      await vi.waitFor(() => expect(show).toHaveBeenCalledWith("run", true));
      expect(tabs()).toMatchObject([{ id: useRun.getState().activeSession, runId: 9, owner: tester }]);
    } else {
      await vi.waitFor(() => expect(tabs()[0]?.owner?.taken).toBe(true));
      expect(take).toHaveBeenCalledExactlyOnceWith(9);
    }
    expect(attach).toHaveBeenCalledExactlyOnceWith(9, expect.anything());
    expect(tabs()).toHaveLength(1);
    for (const mock of [attach, take]) mock.mockRestore();
  });

  it("turns off what works only in the project, and says so", () => {
    offs.push(
      registerRunExecutor({
        id: "coverage",
        label: (n) => `Run '${n}' with Coverage`,
        icon: "run",
        action: "run.coverage",
        supports: () => true,
        prepare: async () => null,
      }),
    );
    useRun.setState({ sessions: [], place: TREE });
    render(<ConfigChooserOverlay />);
    fireEvent.keyDown(search(), { key: "ArrowRight" });
    const item = screen.getByRole("menuitem", { name: "Run 'Orders API' with Coverage" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    const why = "Run 'Orders API' with Coverage works only in the project, not in ORD-733";
    expect(item).toHaveAttribute("data-tooltip", why);
    expect(item).toHaveAccessibleDescription(why);
    // The arrow keys reach it, so that its reason is read; Enter does nothing.
    for (let i = 0; i < 12 && document.activeElement !== item; i++)
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(item).toHaveFocus();
    expect(item).toHaveAttribute("data-tooltip-focus");
    fireEvent.keyDown(item, { key: "Enter" });
    fireEvent.click(item);
    expect(useRun.getState().sessions).toEqual([]);
    expect(item).toBeInTheDocument();
  });

  it("gives up a start of yours that has no tab here, and offers to pass only what can be passed", async () => {
    offs.push(
      registerAction({
        id: "factory.starts.follow",
        title: "follow",
        run: ({ arg }) =>
          (arg as { changed: (told: unknown) => void }).changed({
            why: null,
            starts: [
              {
                id: "w1",
                passable: false,
                name: "Order Tests",
                yours: true,
                task: 52,
                taskName: "ORD-733",
                role: null,
                who: "",
              },
            ],
          }),
      }),
    );
    const inLine = { id: 11, configId: "dotnet:tests", name: "Order Tests", pid: null, running: false, pty: false };
    useHostRuns.setState({
      runs: [
        { ...inLine, id: 10, root: PROJECT, owner: you },
        { ...inLine, root: TREE, owner: you },
      ],
    });
    const stopped = vi.spyOn(commands, "runStop").mockResolvedValue({ status: "ok", data: null });
    render(<ConfigChooserOverlay />);
    const row = (await screen.findByText("Order Tests")).closest<HTMLElement>("[role='option']")!;
    expect(within(row).queryByRole("button", { name: "Start Now" })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Do Not Start Order Tests" }));
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Order Tests will not start." })),
    );
    expect(stopped).toHaveBeenCalledExactlyOnceWith(11);
    stopped.mockRestore();
  });

  it("follows the member whose run it is, from the row and from its menu", () => {
    action("factory.follow.open");
    render(<ConfigChooserOverlay />);
    // The other two are the person's own.
    expect(screen.getAllByRole("button", { name: /^Follow/ })).toHaveLength(1);
    fireEvent.click(within(runs()[0]!).getByRole("button", { name: "Follow Tester" }));
    expect(done).toHaveBeenCalledExactlyOnceWith("factory.follow.open", { task: 52 });
    expect(useRun.getState().chooserOpen).toBe(false);
    act(() => useRun.setState({ chooserOpen: true }));
    fireEvent.keyDown(search(), { key: "Home" });
    fireEvent.keyDown(search(), { key: "ArrowRight" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Follow" }));
    expect(done).toHaveBeenCalledTimes(2);
  });

  it("offers to take a run over, to go to its task, and all of today's menu", () => {
    action("factory.task.open");
    render(<ConfigChooserOverlay />);
    fireEvent.keyDown(search(), { key: "Home" });
    fireEvent.keyDown(search(), { key: "ArrowRight" });
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Open in Browser",
      "Show Console",
      "Rerun",
      "Debug",
      "Take Over",
      "Go to ORD-733",
      "Stop",
      "Edit…",
      "Pin",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Go to ORD-733" }));
    expect(done).toHaveBeenCalledWith("factory.task.open", { task: 52 });
  });

  it("offers what only this task has", () => {
    const start = vi.fn();
    offs.push(
      registerPlaceItems((at) =>
        at.task === 52
          ? [{ id: "f", icon: null, label: "Place an order", detail: "API flow, 6 steps", run: start }]
          : [],
      ),
    );
    render(<ConfigChooserOverlay />);
    expect(screen.getByText("Only in ORD-733")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /^Place an order/ }));
    expect(start).toHaveBeenCalledOnce();
    expect(useRun.getState().chooserOpen).toBe(false);
  });

  it("lists what waits after what runs in its place, says why, and lets it start now", async () => {
    action("factory.starts.now");
    offs.push(
      registerAction({
        id: "factory.starts.follow",
        title: "follow",
        run: ({ arg }) =>
          (arg as { changed: (told: unknown) => void }).changed({
            why: "Memory is at its limit, 4 of 4 GB",
            starts: [
              {
                id: "w1",
                passable: true,
                name: "Order Tests",
                yours: false,
                task: 52,
                taskName: "ORD-733",
                role: "tester",
                who: "Tester",
              },
            ],
          }),
      }),
    );
    render(<ConfigChooserOverlay />);
    const list = await screen.findByRole("listbox", { name: "Running and waiting" });
    const options = within(list).getAllByRole("option");
    expect(options[1]).toHaveTextContent(/Order Tests.*waits/);
    expect(screen.getByText("Memory is at its limit, 4 of 4 GB")).toBeInTheDocument();
    fireEvent.click(within(options[1]!).getByRole("button", { name: "Start Now" }));
    expect(done).toHaveBeenCalledWith("factory.starts.now", { id: "w1", name: "Order Tests" });
    expect(useRun.getState().chooserOpen).toBe(true);
  });
});
