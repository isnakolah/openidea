import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => false,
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
  provideToolWindowService,
  publishWorkPlaces,
  registerPlaceItems,
  useDebugRunSessions,
  type WorkPlace,
} from "@/workbench/contributions";
import { ConfigChooserOverlay } from "./ConfigChooser";
import { resetRuns, useRun, type RunSession } from "./store";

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
      { id: 7, configId: worker.id, name: "worker", startedAt: 2, paused: false, rerun, stop, resume: () => {} },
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

it("keeps Run and Debug for a configuration that isn't running", () => {
  render(<ConfigChooserOverlay />);
  fireEvent.pointerMove(row("idle"));
  expect(screen.getByRole("button", { name: "Run 'idle'" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop 'idle'" })).not.toBeInTheDocument();
});

describe("with a factory", () => {
  const PROJECT = "/dev/orders";
  const TREE = `${PROJECT}.worktrees/CRT-733`;
  const here: WorkPlace = {
    id: "task:52",
    root: TREE,
    ref: "CRT-733",
    title: "Refuse orders after closing",
    branch: "fix/CRT-733",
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
  const action = (id: string) => offs.push(registerAction({ id, title: id, run: ({ arg }) => done(id, arg) }));

  beforeEach(() => {
    done.mockReset();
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
      "CRT-733Orders API:500212 min",
      "mainShop Web1 min",
      "mainOrders API:500048 min",
    ]);
    expect(within(runs()[0]!).getByRole("img", { name: "Tester" })).toBeInTheDocument();
    expect(screen.getByText("Start in CRT-733")).toBeInTheDocument();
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
    stopped.mockRestore();
  });

  it("finds runs by their place, and says when nothing has a name", () => {
    render(<ConfigChooserOverlay />);
    fireEvent.change(search(), { target: { value: "crt-733" } });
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
      "Go to CRT-733",
      "Stop",
      "Edit…",
      "Pin",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Go to CRT-733" }));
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
    expect(screen.getByText("Only in CRT-733")).toBeInTheDocument();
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
                name: "Order Tests",
                yours: false,
                task: 52,
                taskName: "CRT-733",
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
