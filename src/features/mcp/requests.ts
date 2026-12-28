/** Window requests from the built-in MCP server, answered through window-scoped IPC. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { call, commands, type McpUiRequest } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { editorService, opensExternally } from "@/workbench/contributions";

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
/** A page of the design book as `.openidea/design` has it; its own file is the whole book. */
const DESIGN_FILE = /^\/\.openidea\/design\/(?:book|(?:built|next)\/([^/]+)\/page)\.json$/;

/** What to show of the design book for one of its files; `null` for any other file. */
function designOf(path: string): { page?: string } | null {
  const { project } = useProject.getState();
  for (const root of [project?.root, projectIdentity(project)]) {
    if (!root || !path.startsWith(root)) continue;
    const found = DESIGN_FILE.exec(path.slice(root.length).replaceAll("\\", "/"));
    if (found) return found[1] ? { page: found[1] } : {};
  }
  return null;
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
  if (request.type === "game") {
    const game = request;
    // Claude's live game tools: run in the window's Game tab, answered with the tool's result.
    try {
      let result: unknown = null;
      await executeActionOrThrow("game.mcpTool", {
        tool: game.tool,
        args: game.args,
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
      await executeActionOrThrow("run.mcpStart", {
        config: request.config,
        agent: request.agent ?? null,
        place: request.place ?? null,
      });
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
  if (request.type === "runPoints") {
    try {
      const { path, text, line } = request;
      let points: unknown[] = [];
      await executeActionOrThrow("run.mcpPoints", {
        path,
        text,
        line,
        onFound: (found: unknown[]) => (points = found),
      });
      await respondValue(id, true, null, JSON.stringify(points));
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
    const { path, line, column, endLine, endColumn, focus, preview } = request;
    const service = editor();
    const alreadyOpen = service.openPaths?.().includes(path) ?? false;
    const focused = document.activeElement;
    const inAgentPanel = focused?.closest('[data-toolwindow="agents"]');
    const inAgentTab = !inAgentPanel && (getContext().agentSessionFocus || focused?.closest("[data-agent-composer]"));
    const moveFocus = focus ?? !(inAgentPanel || inAgentTab);
    // The book is what a person means by it, not its JSON; a line is asked for by who means the file.
    const design = line == null ? designOf(path) : null;
    if (design) {
      await executeActionOrThrow("factory.design.open", { ...design, focus: moveFocus });
      await respondValue(id, true, null, JSON.stringify({ alreadyOpen, preview: false }));
      return;
    }
    // Activating a file in the composer's own pane would unmount the focused input.
    const kind = service.activeInput?.()?.kind;
    const besideAgent = !moveFocus && inAgentTab && (kind === "agent-session" || kind === "agent-home");
    const options = {
      selection:
        line != null
          ? {
              line: line - 1,
              col: (column ?? 1) - 1,
              endLine: endLine != null ? endLine - 1 : undefined,
              endCol: endLine != null ? (endColumn ?? 1) - 1 : undefined,
            }
          : undefined,
      scroll: "center" as const,
      focus: moveFocus,
      ...(besideAgent ? { side: true } : {}),
      preview: preview ?? false,
    };
    await service.openFile(path, options);
    // Creating the first split can remount the composer. Its restored focus cancels the
    // pending reveal, so finish it in the existing split only if that composer regained focus.
    if (
      besideAgent &&
      !focused?.isConnected &&
      document.activeElement?.closest("[data-agent-composer]") &&
      service.activeInput?.()?.kind === kind &&
      service.openPaths?.().includes(path)
    ) {
      await service.openFile(path, options);
    }
    // A preview open that a later open replaced, or an open that found no pane, ends without an error;
    // only a file that did not reach a tab (and is not handed to another application) is a failure.
    const shown = service.openPaths?.().includes(path) || service.activeInput?.()?.path === path;
    if (!shown && !opensExternally(path)) throw new Error(`${path} was not opened: another request replaced it`);
    // The tab's real state: preview tabs can be off in settings, or the file may sit in a regular tab.
    const inPreview = service.activeInput?.({ previewOnly: true })?.path === path;
    const text = line != null ? service.lastTextEditor?.() : null;
    let selection;
    if (text?.path === path) {
      const { doc, selection: ranges } = text.state;
      const { from, to } = ranges.main;
      const start = doc.lineAt(from);
      const end = doc.lineAt(to);
      selection = {
        startLine: start.number,
        startColumn: from - start.from + 1,
        endLine: end.number,
        endColumn: to - end.from + 1,
      };
    }
    await respondValue(id, true, null, JSON.stringify({ alreadyOpen, preview: inPreview, selection }));
  } catch (error) {
    await send(id, false, String(error)).catch(() => {});
  }
}
