import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { commands, type RunConfig, type RunInfo, type RunOwner as Owner } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { publishWorkPlaces } from "@/workbench/contributions";
import { debugSession, resetRuns, useRun, type RunSession } from "./store";
import { AgentRunHeader, RunTabs, sessionIcon, sessionItems, testsRun } from "./RunView";
import { agentConfig, withAgentStart } from "./agentConfig";
import { resetAgentTabs, runAgent, useAgentTabs } from "./agentRuns";
import { ownerText, type PlacedSession } from "./owner";
import { RunOwner } from "./RunOwner";

const actions = vi.hoisted(() => ({ executeAction: vi.fn() }));
vi.mock("@/platform/actions", async (orig) => ({ ...(await orig<object>()), executeAction: actions.executeAction }));
const notices = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/workbench/contributions", async (orig) => ({ ...(await orig<object>()), notifications: () => notices }));

const config = (extra: Partial<RunConfig> = {}): RunConfig => ({
  id: "c",
  name: "c",
  kind: "spring-boot",
  command: "mvn",
  args: [],
  cwd: null,
  env: {},
  detected: false,
  isTest: false,
  debugAdapter: null,
  ...extra,
});

const session = (extra: Partial<RunSession> = {}): RunSession => ({
  id: "s1",
  config: config(),
  runId: null,
  status: "finished",
  exitCode: 0,
  startedAt: 0,
  endedAt: 1,
  stdinClosed: false,
  ...extra,
});

describe("sessionIcon", () => {
  it("shows the execution arrow while running, the check for tests", () => {
    expect(sessionIcon(session({ status: "running" }))).toBe("run");
    expect(sessionIcon(session({ status: "starting" }))).toBe("run");
    expect(sessionIcon(session({ status: "starting", config: config({ isTest: true }) }))).toBe("check");
  });

  it("shows the red error icon for a failed startup or exit", () => {
    expect(sessionIcon(session({ status: "failed" }))).toBe("error");
    expect(sessionIcon(session({ exitCode: 1 }))).toBe("error");
    expect(sessionIcon(session({ status: "running", startupState: "failed" }))).toBe("error");
  });

  it("shows the configuration's own icon once the process ended (IDEA's third state)", () => {
    expect(sessionIcon(session())).toBe("spring-boot");
    expect(sessionIcon(session({ config: config({ kind: "program" }) }))).toBe("file-binary");
    expect(sessionIcon(session({ config: config({ kind: "npm" }) }))).toBe("file-npm");
  });

  it("never shows the error icon for a session the user stopped", () => {
    expect(sessionIcon(session({ exitCode: 1, stopped: true }))).toBe("spring-boot");
  });
});

describe("debugSession", () => {
  beforeEach(() => {
    resetRuns();
    actions.executeAction.mockClear();
  });

  it("launches the session's configuration through run.debugConfig", () => {
    const c = config();
    useRun.setState({ sessions: [session({ config: c })] });
    debugSession("s1");
    expect(actions.executeAction).toHaveBeenCalledWith("run.debugConfig", c);
  });

  it("prefers the original configuration of a derived run", () => {
    const base = config({ id: "base" });
    useRun.setState({ sessions: [session({ config: config({ id: "derived" }), baseConfig: base })] });
    debugSession("s1");
    expect(actions.executeAction).toHaveBeenCalledWith("run.debugConfig", base);
  });

  it("ignores unknown session ids", () => {
    debugSession("nope");
    expect(actions.executeAction).not.toHaveBeenCalled();
  });
});

describe("testsRun", () => {
  const live = { status: "running" } as RunSession;
  it("ends a watch run's tests with each cycle", () => {
    expect(testsRun({ ...live, watching: true }, { finished: false })).toBe("running");
    expect(testsRun({ ...live, watching: true }, { finished: true })).toBe("done");
    expect(testsRun(live, { finished: true })).toBe("running");
    expect(testsRun({ ...live, status: "finished" }, { finished: false })).toBe("done");
  });
});

describe("agent tabs", () => {
  const agent = {
    taskId: "t1",
    title: "Check the cache",
    provider: "Claude Code",
    branch: null,
  };
  const api = session({
    id: "api",
    config: withAgentStart(config({ id: "api", name: "Api" }), agent),
    status: "running",
  });
  const curl = session({
    id: "curl",
    config: agentConfig("_agent_curl", "curl -si localhost:5080", "/p", {}, { kind: "host" }, agent),
    status: "finished",
    startedAt: new Date(2026, 11, 7, 12, 44, 4).getTime(),
  });
  const user = session({
    id: "user",
    config: config({ id: "user", name: "Tests" }),
    status: "running",
  });

  beforeEach(() => {
    resetRuns(false);
    resetAgentTabs();
  });
  afterEach(cleanup);

  it("carry the agent's logo, their state and an unread dot; the user's tabs keep theirs", () => {
    useRun.setState({ sessions: [api, curl, user], activeSession: "curl" });
    useAgentTabs.setState({ unread: new Set(["api"]) });
    render(<RunTabs />);
    expect(screen.getAllByRole("img", { name: "Started by Claude Code" })).toHaveLength(2);
    expect(screen.getByRole("img", { name: "Running" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Finished" })).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "New output" })).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Tests/ }).querySelector("[role=img]")).toBeNull();
  });

  it("show Stopped by you for a process the user stopped", () => {
    useRun.setState({
      sessions: [{ ...api, status: "finished", stopped: true }],
    });
    render(<RunTabs />);
    expect(screen.getByRole("img", { name: "Stopped by you" })).toBeTruthy();
  });

  it("stay on the tab you pick, and go with the agent again from its running one", () => {
    useRun.setState({ sessions: [api, curl], activeSession: "api" });
    render(<RunTabs />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /curl/ }));
    expect(useRun.getState().activeSession).toBe("curl");
    expect(useAgentTabs.getState().follow).toBe(false);
    fireEvent.click(screen.getByRole("tab", { name: /Api/ }));
    expect(useAgentTabs.getState().follow).toBe(true);
  });

  it("say above the console what the agent started and how it is doing", () => {
    const { rerender } = render(<AgentRunHeader session={api} agent={runAgent(api.config)!} ready />);
    expect(screen.getByText(/^Run configuration Api · started by Claude Code at /)).toBeTruthy();
    expect(screen.getByText("Running · ready")).toBeTruthy();
    rerender(<AgentRunHeader session={curl} agent={runAgent(curl.config)!} ready={false} />);
    expect(screen.getByText(/^Command from Claude Code · 12:44:04/)).toBeTruthy();
    expect(screen.getByText("Finished · exit 0")).toBeTruthy();
    const stopped = {
      ...api,
      status: "finished" as const,
      stopped: true,
      exitCode: 143,
    };
    rerender(<AgentRunHeader session={stopped} agent={runAgent(api.config)!} ready />);
    expect(screen.getByText("Stopped by you")).toBeTruthy();
  });
});

describe("whose run it is", () => {
  const TREE = "/dev/orders.worktrees/ORD-733";
  const at = { branch: null, isProject: false, order: 1 };
  const tester: Owner = { kind: "member", name: "Tester", role: "tester", task: 52, startedBy: null, taken: false };
  const taken: Owner = { kind: "you", name: "", role: "tester", task: 52, startedBy: "Tester", taken: true };
  const NOW = 100 * 60_000;
  const run = (extra: Partial<PlacedSession> = {}): PlacedSession => ({
    ...session({
      config: config({ name: "Orders API" }),
      runId: 7,
      status: "running",
      startedAt: Date.now() - 12 * 60_000,
    }),
    root: TREE,
    owner: tester,
    ...extra,
  });
  const answer = (owner: Owner) => ({ status: "ok", data: { owner } as RunInfo }) as const;
  function Header() {
    const shown = useRun((s) => s.sessions[0]);
    return shown ? <RunOwner session={shown} /> : null;
  }

  beforeEach(() => {
    resetRuns(false);
    notices.notify.mockClear();
    useProject.setState({ project: { root: "/dev/orders", name: "orders" } as never });
    publishWorkPlaces({
      factory: true,
      tab: null,
      places: [{ ...at, id: "task:52", root: TREE, ref: "ORD-733", title: "Refuse orders after closing", task: 52 }],
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    useProject.setState({ project: null });
  });

  it("says who started it, and when", () => {
    const you: Owner = { ...taken, role: null, startedBy: null, taken: false };
    const agent: Owner = { ...tester, kind: "agent", name: "Claude Code", role: null };
    const said = (owner: Owner, minutes: number) => ownerText(owner, NOW - minutes * 60_000, NOW);
    expect(said(tester, 12)).toBe("Started by the Tester 12 min ago");
    expect(said(taken, 12)).toBe("Yours. The Tester started it 12 min ago");
    expect(said(you, 0)).toBe("Started by you just now");
    expect(said(agent, 65)).toBe("Started by Claude Code 1 h 5 min ago");
    expect(said({ ...agent, name: "" }, 1)).toBe("Started by an agent 1 min ago");
  });

  it("is named by its place in the tabs when they are of several, and only in the tooltip when not", () => {
    const orders = { ...at, id: "project", root: "/dev/orders", ref: "orders", title: "orders", task: null };
    publishWorkPlaces({
      factory: true,
      tab: null,
      places: [
        { ...orders, isProject: true, order: 0 },
        { ...at, id: "task:52", root: TREE, ref: "ORD-733", title: "Refuse orders after closing", task: 52 },
      ],
    });
    const here = run({ id: "a" });
    const project = run({ id: "b", root: null });
    const names = (sessions: PlacedSession[]) =>
      sessionItems(sessions, [], new Set(), Infinity, true).map((tab) => tab.label);
    expect(names([here, project])).toEqual(["ORD-733 · Orders API", "orders · Orders API"]);
    expect(names([here, run({ id: "c" })])).toEqual(["Orders API", "Orders API"]);
    expect(sessionItems([here], [], new Set(), Infinity, true)[0]!.tooltip).toContain("ORD-733");
  });

  it("is not there without a factory", () => {
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    const { container } = render(<RunOwner session={run()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("changes hands with Take Over and Hand Back, and each can be undone", async () => {
    const take = vi.spyOn(commands, "runTakeOver").mockResolvedValue(answer(taken));
    const back = vi.spyOn(commands, "runHandBack").mockResolvedValue(answer(tester));
    useRun.setState({ sessions: [run()] });
    render(<Header />);
    expect(screen.getByText("ORD-733")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Take Over" });
    button.focus();
    fireEvent.click(button);
    await screen.findByText("Yours. The Tester started it 12 min ago");
    expect(take).toHaveBeenCalledWith(7);
    expect(screen.getByRole("button", { name: "Hand Back" })).toBe(document.activeElement);
    const notice = notices.notify.mock.calls[0]![0];
    expect(notice.title).toBe("It is yours now. The Tester leaves it alone.");
    notice.actions[0].run();
    await screen.findByRole("button", { name: "Take Over" });
    expect(back).toHaveBeenCalledWith(7);
    // Undoing says nothing of its own.
    expect(notices.notify).toHaveBeenCalledTimes(1);
  });

  it("stays as it is when the host refuses, and says why", async () => {
    vi.spyOn(commands, "runHandBack").mockResolvedValue({
      status: "error",
      error: { kind: "other", message: "Tester does not work on this any more" } as never,
    });
    useRun.setState({ sessions: [run({ owner: taken })] });
    render(<Header />);
    fireEvent.click(screen.getByRole("button", { name: "Hand Back" }));
    await waitFor(() => expect(notices.notify).toHaveBeenCalledTimes(1));
    expect(notices.notify.mock.calls[0]![0]).toMatchObject({
      level: "error",
      body: "Tester does not work on this any more",
    });
    expect(screen.getByRole("button", { name: "Hand Back" })).toBeTruthy();
  });

  it("offers nothing for your own run or one that is over", () => {
    const { rerender } = render(<RunOwner session={run({ owner: { ...taken, taken: false, startedBy: null } })} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<RunOwner session={run({ status: "finished", exitCode: 0 })} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Finished · exit 0")).toBeTruthy();
  });
});
