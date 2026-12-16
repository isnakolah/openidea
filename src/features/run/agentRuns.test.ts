import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunConfig } from "@/platform/ipc";
import {
  agentConfig,
  agentName,
  agentTask,
  agentTaskLabel,
  startedByAgent,
  withAgentStart,
  withAgentTask,
} from "./agentConfig";
import {
  agentIconOf,
  agentStarted,
  agentTabState,
  agentCommandsLike,
  archivedAgentSessions,
  findReadyLine,
  markReadyLine,
  pickRunTab,
  readyLineOf,
  resetAgentTabs,
  runAgent,
  setFollowAgentTabs,
  useAgentTabs,
  watchAgentTabs,
} from "./agentRuns";
import { ConsoleModel } from "./console";
import { openSampleConsoleSession, resetRuns, runtime, useRun, type RunSession } from "./store";

const plain: RunConfig = {
  id: "npm:dev",
  name: "dev",
  kind: "npm",
  command: "npm",
  args: ["run", "dev"],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};

function session(id: string, config: RunConfig, status: RunSession["status"], endedAt: number | null): RunSession {
  return { id, config, runId: null, status, exitCode: 0, startedAt: 0, endedAt, stdinClosed: false };
}

describe("agent tabs", () => {
  it("run the command line on pipes, on this machine", () => {
    const config = agentConfig("_agent_build", "cargo build", "/project", { A: "1" }, { kind: "host" });
    expect(agentName(config)).toBe("_agent_build");
    expect(agentName(plain)).toBeNull();
    expect(config).toMatchObject({
      id: "mcp-agent:_agent_build",
      name: "_agent_build",
      command: "cargo build",
      args: [],
      cwd: "/project",
      target: "",
      allowParallel: true,
    });
    expect(config.emulateTerminal).toBeFalsy();
    expect(config.env).toMatchObject({ A: "1" });
    expect(config.params).toHaveProperty("mcp.agentShell");
    expect(config.params?.["mcp.agentTarget"]).toBe(JSON.stringify({ kind: "host" }));
  });

  it("stores the approved container target in the config reused by reruns", () => {
    const target = { kind: "container", id: "a".repeat(64) } as const;
    const config = agentConfig("_agent_build", "in dev container app: cargo build", "/project", {}, target);
    expect(config.params?.["mcp.agentTarget"]).toBe(JSON.stringify(target));
  });

  it("are labelled with the work item of the agent task that started them", () => {
    const agent = { taskId: "t1", title: "Fix the crash", provider: "Claude Code", branch: "agent/8447-crash" };
    const config = agentConfig("_agent_cargo nextest", "cargo nextest run", "/p", {}, { kind: "host" }, agent);
    expect(agentTask(config)).toEqual({ provider: "Claude Code", title: "Fix the crash", label: "#8447" });
    expect(agentTaskLabel(config, config.name)).toBe("#8447 · cargo nextest");
    const saved = withAgentTask(plain, { ...agent, branch: null });
    expect(agentTaskLabel(saved, saved.name)).toBe("dev");
    expect(agentTask(saved)?.label).toBeNull();
    expect(agentTask(plain)).toBeNull();
    expect(agentTaskLabel(plain, "dev")).toBe("dev");
    expect(withAgentTask(plain, null)).toBe(plain);
  });

  it("archive the oldest finished ones beyond the limit, never a running one or another run", () => {
    const agent = (name: string) => agentConfig(name, "true", "/p", {}, { kind: "host" });
    const sessions = [
      session("old", agent("_agent_old"), "finished", 1),
      session("failed", agent("_agent_failed"), "failed", 2),
      session("live", agent("_agent_live"), "running", null),
      session("new", agent("_agent_new"), "finished", 3),
      session("user", plain, "finished", 0),
    ];
    expect(archivedAgentSessions(sessions, 1).map((s) => s.id)).toEqual(["failed", "old"]);
    expect(archivedAgentSessions(sessions, 3)).toEqual([]);
    expect(archivedAgentSessions(sessions, 0).map((s) => s.id)).toEqual(["new", "failed", "old"]);
  });
});

describe("the runs of a command", () => {
  it("are its live agent tabs, whatever the IDE put before it", () => {
    const at = (id: string, command: string, live: boolean) =>
      session(id, agentConfig(`_agent_${id}`, command, "/p", {}, { kind: "host" }), live ? "running" : "finished", 1);
    const sessions = [
      at("a", "python3 seed.py", true),
      at("b", "in dev container app: python3 seed.py", true),
      at("c", "python3 seed.py", false),
      at("d", "python3 other.py", true),
      session("user", { ...plain, command: "python3 seed.py" }, "running", null),
    ];
    expect(agentCommandsLike(sessions, "python3 seed.py ").map((s) => s.id)).toEqual(["a", "b"]);
  });
});

const task = {
  taskId: "t1",
  title: "Check the cache",
  provider: "Claude Code",
  branch: null,
};

describe("who started a run", () => {
  it("is the agent of a command tab or of a configuration it ran, never the user", () => {
    expect(startedByAgent(plain)).toBe(false);
    expect(runAgent(plain)).toBeNull();
    expect(runAgent(agentConfig("_agent_curl", "curl", "/p", {}, { kind: "host" }))).toEqual({
      name: null,
      icon: "toolwindow-agents",
      color: "var(--agent-default)",
    });
    const api = withAgentStart(plain, task);
    expect(startedByAgent(api)).toBe(true);
    expect(runAgent(api)).toEqual({
      name: "Claude Code",
      icon: "agent-claude",
      color: "var(--agent-claude)",
    });
    // An MCP client that is not an OpenIDEA task still started it.
    expect(runAgent(withAgentStart(plain, null))?.name).toBeNull();
  });

  it("shows the agent's logo by its display name", () => {
    expect(agentIconOf("Claude Code")).toBe("agent-claude");
    expect(agentIconOf("Codex")).toBe("agent-codex");
    expect(agentIconOf("GitHub Copilot")).toBe("agent-copilot");
    expect(agentIconOf("My own agent")).toBe("toolwindow-agents");
    expect(agentIconOf(null)).toBe("toolwindow-agents");
  });

  it("has a state: running, stopped by you, or finished", () => {
    expect(agentTabState({ status: "starting" })).toBe("running");
    expect(agentTabState({ status: "stopping", stopped: true })).toBe("running");
    expect(agentTabState({ status: "finished", stopped: true })).toBe("stopped");
    expect(agentTabState({ status: "finished" })).toBe("finished");
    expect(agentTabState({ status: "failed" })).toBe("finished");
  });
});

describe("the ready line", () => {
  const model = (text: string) => {
    const m = new ConsoleModel();
    m.append({ kind: "stdout", text });
    return m;
  };

  it("is the newest console line the agent's pattern matched", () => {
    const m = model("\u001b[32minfo\u001b[0m: start\n  Now listening on: http://localhost:5080\nhit\n");
    expect(findReadyLine(m.lines, "Now listening on: http://localhost:5080")).toBe(m.lines[1]!.id);
    expect(findReadyLine(m.lines, "info: start")).toBe(m.lines[0]!.id);
    expect(findReadyLine(m.lines, "listening on: http")).toBe(m.lines[1]!.id);
    expect(findReadyLine(m.lines, "missing")).toBeNull();
    expect(findReadyLine(m.lines, "  ")).toBeNull();
  });

  it("belongs to the run it matched in", () => {
    const ready = { s1: { runId: 4, text: "up", lineId: 7 } };
    expect(readyLineOf({ id: "s1", runId: 4 }, ready)).toBe(7);
    expect(readyLineOf({ id: "s1", runId: 5 }, ready)).toBeNull();
    expect(readyLineOf({ id: "s2", runId: 4 }, ready)).toBeNull();
  });
});

describe("following the agent's tabs", () => {
  let dispose = () => {};
  const agentTab = (name: string, startedAt: number): string => {
    const id = openSampleConsoleSession("long");
    const config = agentConfig(name, "true", "/p", {}, { kind: "host" });
    useRun.setState((s) => ({
      sessions: s.sessions.map((x) => (x.id === id ? { ...x, config, startedAt, runId: startedAt } : x)),
    }));
    return id;
  };
  const write = (id: string, text: string) => {
    runtime(id)!.console.append({ kind: "stdout", text });
    useRun.setState((s) => ({
      versions: { ...s.versions, [id]: (s.versions[id] ?? 0) + 1 },
    }));
  };

  beforeEach(() => {
    resetRuns(false);
    resetAgentTabs();
    dispose = watchAgentTabs();
  });
  afterEach(() => dispose());

  it("selects the agent's latest tab, and pauses when the user picks another", () => {
    const api = agentTab("_agent_api", 1);
    const curl = agentTab("_agent_curl", 2);
    expect(useRun.getState().activeSession).toBe(curl);
    pickRunTab(api);
    expect(useAgentTabs.getState().follow).toBe(false);
    expect(useRun.getState().activeSession).toBe(api);
    setFollowAgentTabs(true);
    expect(useRun.getState().activeSession).toBe(curl);
    // Picking the selected tab again keeps following.
    pickRunTab(curl);
    expect(useAgentTabs.getState().follow).toBe(true);
  });

  it("keeps the user's tab when an agent starts one while following is off", () => {
    const api = agentTab("_agent_api", 1);
    pickRunTab(api);
    setFollowAgentTabs(false);
    const curl = agentTab("_agent_curl", 2);
    agentStarted(curl, api);
    expect(useRun.getState().activeSession).toBe(api);
    setFollowAgentTabs(true);
    agentStarted(curl, api);
    expect(useRun.getState().activeSession).toBe(curl);
  });

  it("marks new output of an agent tab that is not selected as unread until it is", () => {
    const api = agentTab("_agent_api", 1);
    const curl = agentTab("_agent_curl", 2);
    write(curl, "x-cache: MISS\n");
    expect(useAgentTabs.getState().unread.size).toBe(0);
    write(api, "HybridCache hit\n");
    expect([...useAgentTabs.getState().unread]).toEqual([api]);
    pickRunTab(api);
    expect(useAgentTabs.getState().unread.size).toBe(0);
  });

  it("marks the ready line once it reaches the console", () => {
    const api = agentTab("_agent_api", 1);
    write(api, "building\n");
    markReadyLine("_agent_api", "Now listening on: http://localhost:5080");
    const session = () => useRun.getState().sessions.find((s) => s.id === api)!;
    expect(readyLineOf(session(), useAgentTabs.getState().ready)).toBeNull();
    write(api, "Now listening on: http://localhost:5080\n");
    const line = runtime(api)!.console.lines.at(-1)!;
    expect(readyLineOf(session(), useAgentTabs.getState().ready)).toBe(line.id);
    markReadyLine("_agent_unknown", "x");
    expect(Object.keys(useAgentTabs.getState().ready)).toEqual([api]);
  });
});
