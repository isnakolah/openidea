/** Run configurations of commands agents run through the IDE's MCP server (`run_command`). */
import type { IpcPath, McpAgentRunTarget, McpRunAgent, RunConfig } from "@/bindings";
import { agentRunLabel, workItemKey } from "@/platform/agentWorkItem";
import { workflowSettings } from "@/platform/workflowSettings";

/** Names the agent tab a run belongs to; the backend logs it for the agent. */
export const AGENT_PARAM = "mcp.agentRun";
/** Settings › Tools › Terminal › Shell path, which the backend runs the command line with. */
const SHELL_PARAM = "mcp.agentShell";
const TARGET_PARAM = "mcp.agentTarget";

/** The agent task a run was started for (`McpRunAgent`): its id, title, agent, branch and work item. */
const AGENT_TASK_PARAM = "agent.task";
const AGENT_TITLE_PARAM = "agent.title";
const AGENT_PROVIDER_PARAM = "agent.provider";
const AGENT_BRANCH_PARAM = "agent.branch";
const AGENT_LABEL_PARAM = "agent.label";

/** `config` tagged with the agent task that started it (unchanged without one). */
export function withAgentTask<T extends Pick<RunConfig, "params">>(
  config: T,
  agent: McpRunAgent | null | undefined,
): T {
  if (!agent) return config;
  const params: Record<string, string> = {
    ...config.params,
    [AGENT_TASK_PARAM]: agent.taskId,
    [AGENT_TITLE_PARAM]: agent.title,
    [AGENT_PROVIDER_PARAM]: agent.provider,
  };
  if (agent.branch) {
    params[AGENT_BRANCH_PARAM] = agent.branch;
    params[AGENT_LABEL_PARAM] = workItemKey(agent.branch);
  }
  return { ...config, params };
}

/** Who started a run: the agent and task, or `null` for a run the user started. */
export function agentTask(
  config: Pick<RunConfig, "params">,
): { provider: string; title: string; label: string | null } | null {
  const params = config.params;
  if (!params?.[AGENT_TASK_PARAM]) return null;
  return {
    provider: params[AGENT_PROVIDER_PARAM] ?? "",
    title: params[AGENT_TITLE_PARAM] ?? "",
    label: params[AGENT_LABEL_PARAM] ?? null,
  };
}

/** The tab label of a run an agent task started: `#8447 · cargo nextest`; `name` for any other. */
export function agentTaskLabel(config: Pick<RunConfig, "params">, name: string): string {
  const task = agentTask(config);
  if (!task) return name;
  return agentRunLabel(name.startsWith(AGENT_TAB_PREFIX) ? name.slice(AGENT_TAB_PREFIX.length) : name, task.label);
}

/** Marks a run configuration an agent started through the MCP server (`execute_run_configuration`). */
const AGENT_STARTED_PARAM = "mcp.agentStarted";

/** `config` marked as started by an agent, and tagged with its task when it has one. */
export function withAgentStart<T extends Pick<RunConfig, "params">>(
  config: T,
  agent: McpRunAgent | null | undefined,
): T {
  const tagged = withAgentTask(config, agent);
  return {
    ...tagged,
    params: { ...tagged.params, [AGENT_STARTED_PARAM]: "1" },
  };
}

/** Whether an agent started the run: its `run_command` tab or a configuration it ran. */
export function startedByAgent(config: Pick<RunConfig, "params">): boolean {
  const params = config.params;
  return !!params && (!!params[AGENT_PARAM] || !!params[AGENT_STARTED_PARAM] || !!params[AGENT_TASK_PARAM]);
}

/** What the backend prefixes every agent tab's name with. */
const AGENT_TAB_PREFIX = "_agent_";

/** The agent tab name of a configuration, or `null` for any other run. */
export function agentName(config: Pick<RunConfig, "params">): string | null {
  return config.params?.[AGENT_PARAM] ?? null;
}

/**
 * The command line and approved execution target of agent tab `name`. The console shows output
 * from the process's pipes and sends the user's input lines.
 */
export function agentConfig(
  name: string,
  command: string,
  cwd: IpcPath,
  env: Record<string, string>,
  target: McpAgentRunTarget,
  agent?: McpRunAgent | null,
): RunConfig {
  const terminal = workflowSettings().terminal;
  return withAgentTask<RunConfig>(
    {
      id: `mcp-agent:${name}`,
      name,
      kind: "shell",
      command,
      args: [],
      cwd,
      env: { ...terminal.env, ...env },
      detected: false,
      isTest: false,
      debugAdapter: null,
      allowParallel: true,
      params: {
        [AGENT_PARAM]: name,
        [SHELL_PARAM]: terminal.shellPath,
        [TARGET_PARAM]: JSON.stringify(target),
      },
      // The backend starts the shell or Dev Containers CLI on this machine.
      target: "",
    },
    agent,
  );
}
