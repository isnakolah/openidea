import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { RunConfig } from "@/platform/ipc";
import { debugSession, resetRuns, useRun, type RunSession } from "./store";
import { AgentRunHeader, RunTabs, sessionIcon, testsRun } from "./RunView";
import { agentConfig, withAgentStart } from "./agentConfig";
import { resetAgentTabs, runAgent, useAgentTabs } from "./agentRuns";

const actions = vi.hoisted(() => ({ executeAction: vi.fn() }));
vi.mock("@/platform/actions", async (orig) => ({ ...(await orig<object>()), executeAction: actions.executeAction }));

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

  it("shows the red error icon for a failed exit", () => {
    expect(sessionIcon(session({ status: "failed" }))).toBe("error");
    expect(sessionIcon(session({ exitCode: 1 }))).toBe("error");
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

  it("offer Follow the agent's tabs; picking another tab pauses it", () => {
    useRun.setState({ sessions: [api, curl], activeSession: "curl" });
    render(<RunTabs />);
    const follow = screen.getByRole("checkbox", {
      name: "Follow the agent's tabs",
    });
    expect(follow).toBeChecked();
    fireEvent.click(screen.getByRole("tab", { name: /Api/ }));
    expect(useRun.getState().activeSession).toBe("api");
    expect(follow).not.toBeChecked();
    fireEvent.click(follow);
    expect(useAgentTabs.getState().follow).toBe(true);
  });

  it("show no follow toggle without agent tabs", () => {
    useRun.setState({ sessions: [user] });
    render(<RunTabs />);
    expect(screen.queryByRole("checkbox")).toBeNull();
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
