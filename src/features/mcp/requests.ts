/** Window requests from the built-in MCP server, answered through window-scoped IPC. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { call, commands, type McpUiRequest } from "@/platform/ipc";
import { editorService } from "@/workbench/contributions";

type Confirm = Extract<McpUiRequest, { type: "confirm" }> & { id: number; error?: string };
export const useMcpConfirms = create<{ queue: Confirm[] }>(() => ({ queue: [] }));
export type Respond = (id: number, allow: boolean, error?: string) => Promise<void>;
const respond: Respond = async (id, allow, error) => {
  await call(commands.mcpRespond(id, allow, error ?? null));
};
const respondValue = async (id: number, allow: boolean, error: string | null, value: string | null) => {
  await call(commands.mcpRespondWith(id, allow, error, value));
};
const sending = new Set<number>();
/** `prepareCommit` requests still waiting for their outcome. */
const openCommits = new Set<number>();
/** `preparePush` requests still waiting for their outcome. */
const openPushes = new Set<number>();
/** The host closed request `id` (answered elsewhere, timed out, or its caller went away). */
export function requestClosed(id: number) {
  openCommits.delete(id);
  openPushes.delete(id);
  dropConfirm(id);
}
export function dropConfirm(id: number) {
  sending.delete(id);
  useMcpConfirms.setState((s) => ({ queue: s.queue.filter((c) => c.id !== id) }));
}
export function answerConfirm(c: Confirm, allow: boolean, send: Respond = respond) {
  dropConfirm(c.id);
  sending.add(c.id);
  void send(c.id, allow).then(
    () => sending.delete(c.id),
    (error: unknown) => {
      if (!sending.delete(c.id)) return;
      useMcpConfirms.setState((s) => ({ queue: [{ ...c, error: String(error) }, ...s.queue] }));
    },
  );
}
/**
 * The window stops answering: its own requests are denied; a background project's are dropped
 * unanswered, and the host shows them in another window once this one stops being ready.
 */
export function denyAll(send: Respond = respond) {
  const queue = useMcpConfirms.getState().queue;
  useMcpConfirms.setState({ queue: [] });
  sending.clear();
  for (const c of queue) if (!c.background) void send(c.id, false).catch(() => {});
}
export async function handleMcpRequest(
  id: number,
  request: McpUiRequest,
  send: Respond = respond,
  editor = editorService,
) {
  if (request.type === "confirm") {
    useMcpConfirms.setState((s) =>
      s.queue.some((c) => c.id === id) ? s : { queue: [...s.queue, { ...request, id }] },
    );
    return;
  }
  if (request.type === "prepareCommit") {
    // The window answers once the user commits, declines or the checks fail; later, the agent
    // session hears of it as its next message.
    openCommits.add(id);
    const answer = async (outcome: object) => {
      if (!openCommits.delete(id)) return false;
      return respondValue(id, true, null, JSON.stringify(outcome)).then(
        () => true,
        () => false,
      );
    };
    try {
      await executeActionOrThrow("agents.prepareCommit", {
        message: request.message,
        files: request.files,
        agent: request.agent,
        respond: answer,
      });
    } catch (error) {
      if (openCommits.delete(id))
        await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "preparePush") {
    // As a prepared commit: the window answers once the user pushes or closes the Push dialog.
    openPushes.add(id);
    const answer = async (outcome: object) => {
      if (!openPushes.delete(id)) return false;
      return respondValue(id, true, null, JSON.stringify(outcome)).then(
        () => true,
        () => false,
      );
    };
    try {
      await executeActionOrThrow("agents.preparePush", {
        repo: request.repo,
        remote: request.remote,
        branch: request.branch,
        agent: request.agent,
        respond: answer,
      });
    } catch (error) {
      if (openPushes.delete(id))
        await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "testResults" || request.type === "rerunFailedTests") {
    // The Run tool window's test tree, read for the agent's test tools.
    try {
      let result: object | null = null;
      const onResult = (value: object) => (result = value);
      if (request.type === "testResults")
        await executeActionOrThrow("run.mcpTestResults", { runIds: request.runs, waitMs: request.waitMs, onResult });
      else await executeActionOrThrow("run.mcpRerunFailedPlan", { runId: request.run, onResult });
      await respondValue(id, true, null, result === null ? null : JSON.stringify(result));
    } catch (error) {
      await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "showTerminal") {
    // The terminal an agent session runs commands in: a Terminal tab, the focus left where it is.
    try {
      await executeActionOrThrow("terminal.agentTab", {
        terminalId: request.terminal,
        name: request.title,
        cwd: request.cwd,
      });
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "stageCall") {
    // An agent's edit about to land: Follow shows where first; the host goes ahead after a short wait anyway.
    try {
      await executeActionOrThrow("agents.stageCall", request);
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "showPreview") {
    // A page an agent made for the user: rendered beside its editor, the focus left where it is.
    try {
      await executeActionOrThrow("web.showPreview", { path: request.path });
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "commentReply") {
    const reply = request;
    // Claude's answer to a comment the user sent it: posted in that comment's thread.
    try {
      await executeActionOrThrow("comments.mcpReply", {
        threadId: reply.threadId,
        text: reply.text,
        choices: reply.choices,
        taskId: reply.taskId,
        criterion: reply.criterion ?? null,
      });
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "browser") {
    const browser = request;
    // Claude's built-in browser tools: run in the project's browser tab, answered with the tool's result.
    try {
      let result: unknown = null;
      await executeActionOrThrow("browser.mcpTool", {
        tool: browser.tool,
        args: browser.args,
        agent: browser.agent ?? null,
        onResult: (value: unknown) => (result = value),
      });
      await respondValue(id, true, null, typeof result === "string" ? result : JSON.stringify(result));
    } catch (error) {
      await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "api") {
    // The API testing tools: run by the Endpoints window, where the user follows them.
    try {
      let result = "";
      await executeActionOrThrow("http.mcpTool", {
        tool: request.tool,
        args: request.args,
        agent: request.agent ?? null,
        onResult: (value: string) => (result = value),
      });
      await respondValue(id, true, null, result);
    } catch (error) {
      await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "runConfiguration") {
    // A run configuration an agent started: a Run tool window tab, as if the user pressed Run.
    try {
      await executeActionOrThrow("run.mcpStart", { config: request.config, agent: request.agent ?? null });
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "debugConfiguration") {
    // The IDE's Debug action builds the launch; the answer carries the session it started.
    try {
      let session: number | null = null;
      await executeActionOrThrow("debug.mcpStart", {
        config: request.config,
        onStarted: (started: number) => (session = started),
      });
      await respondValue(id, true, null, session == null ? null : String(session));
    } catch (error) {
      await respondValue(id, false, error instanceof Error ? error.message : String(error), null).catch(() => {});
    }
    return;
  }
  if (request.type === "setBreakpoint") {
    try {
      await executeActionOrThrow("debug.mcpSetBreakpoint", request);
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "removeBreakpoints") {
    try {
      await executeActionOrThrow("debug.mcpRemoveBreakpoints", request);
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "flushBreakpoints") {
    try {
      await executeActionOrThrow("debug.mcpFlushBreakpoints", undefined);
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  if (request.type === "agentRun") {
    // The Run tool window starts it in the agent tab; the answer says whether it started.
    try {
      const { name, command, cwd, env, target, agent } = request;
      await executeActionOrThrow("run.agentStart", { name, command, cwd, env, target, agent });
      await send(id, true);
    } catch (error) {
      await send(id, false, error instanceof Error ? error.message : String(error)).catch(() => {});
    }
    return;
  }
  try {
    await editor().openFile(request.path, {
      selection: request.line != null ? { line: request.line - 1, col: (request.column ?? 1) - 1 } : undefined,
      focus: true,
    });
    await send(id, true);
  } catch (error) {
    await send(id, false, String(error)).catch(() => {});
  }
}
