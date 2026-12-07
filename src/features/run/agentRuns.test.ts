import { describe, expect, it } from "vitest";
import type { RunConfig } from "@/platform/ipc";
import { agentConfig, agentName, agentTask, agentTaskLabel, withAgentTask } from "./agentConfig";
import { archivedAgentSessions } from "./agentRuns";
import type { RunSession } from "./store";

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
