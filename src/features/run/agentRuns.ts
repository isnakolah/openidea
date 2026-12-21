/** The Run tool window's agent tabs: starting them, following them, and archiving finished ones. */
import { create } from "zustand";
import type { McpUiRequest } from "@/bindings";
import { agentMayReveal } from "@/platform/agentReveal";
import { onIdeEvent, type RunId } from "@/platform/ipc";
import { agentRunSettings } from "@/platform/workflowSettings";
import { isIconName } from "@/ui";
import { toolWindowService } from "@/workbench/contributions";
import { agentConfig, agentName, agentTask, startedByAgent } from "./agentConfig";
import type { ConsoleLine } from "./console";
import { closeSession, isLive, runtime, startRun, useRun, type RunSession } from "./store";

export type AgentRunRequest = Omit<Extract<McpUiRequest, { type: "agentRun" }>, "type">;

/** Starts an agent's command in its tab (reused once its last command finished). */
export async function startAgentRun(request: AgentRunRequest): Promise<void> {
  const config = agentConfig(request.name, request.command, request.cwd, request.env, request.target, request.agent);
  const existing = useRun.getState().sessions.find((s) => s.config.id === config.id);
  // The backend refuses a running name first; nothing here stops a run on the agent's behalf.
  if (existing && isLive(existing)) throw new Error(`${request.name} is still running`);
  const before = useRun.getState().activeSession;
  const session = await startRun(config, existing?.id);
  if (!session || session.status === "failed") throw new Error("The command did not start");
  agentStarted(session.id, before);
}

const endedAt = (s: RunSession) => s.endedAt ?? s.startedAt;

/** The live `run_command` tabs of `command`. The IDE may have put something before it (`in dev container …:`). */
export const agentCommandsLike = (sessions: readonly RunSession[], command: string): RunSession[] =>
  sessions.filter((s) => isLive(s) && agentName(s.config) !== null && s.config.command.endsWith(command.trim()));

/** Finished agent tabs beyond the newest `limit`: the archive, newest first. Running ones never are. */
export function archivedAgentSessions(sessions: readonly RunSession[], limit: number): RunSession[] {
  return sessions
    .filter((s) => agentName(s.config) !== null && !isLive(s))
    .sort((a, b) => endedAt(b) - endedAt(a))
    .slice(Math.max(0, limit));
}

/** Closes the oldest archived agent tabs beyond the archive limit. */
export function trimAgentArchive() {
  const { tabLimit, archiveLimit } = agentRunSettings();
  const archived = archivedAgentSessions(useRun.getState().sessions, tabLimit);
  for (const s of archived.slice(archiveLimit)) closeSession(s.id, { agentTabClosed: false });
}

/** Closes every archived agent tab. */
export function closeAgentArchive() {
  const archived = archivedAgentSessions(useRun.getState().sessions, agentRunSettings().tabLimit);
  for (const s of archived) closeSession(s.id);
}

/** The agent that started a run: its display name (`null` when the MCP client is not an OpenIDEA task), logo and colour. */
export interface RunAgent {
  name: string | null;
  icon: string;
  /** CSS colour of the agent (Claude Code orange, others neutral). */
  color: string;
}

export function runAgent(config: RunSession["config"]): RunAgent | null {
  if (!startedByAgent(config)) return null;
  const name = agentTask(config)?.provider || null;
  return { name, icon: agentIconOf(name), color: agentColorOf(name) };
}

/** The logo of an agent by its display name: `Claude Code` → `agent-claude`, `GitHub Copilot` → `agent-copilot`. */
export function agentIconOf(name: string | null): string {
  const words = (name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  for (const id of [words.join("-"), ...words]) if (id && isIconName(`agent-${id}`)) return `agent-${id}`;
  return "toolwindow-agents";
}

function agentColorOf(name: string | null): string {
  return name?.toLowerCase().includes("claude") ? "var(--agent-claude)" : "var(--agent-default)";
}

/** An agent tab's state dot: running, stopped by the user, or finished however it ended. */
export type AgentTabState = "running" | "stopped" | "finished";

export function agentTabState(s: Pick<RunSession, "status" | "stopped">): AgentTabState {
  if (isLive(s)) return "running";
  return s.stopped ? "stopped" : "finished";
}

/** The line the agent waited for (`pattern`), by session: for the run it matched in. */
interface ReadyLine {
  runId: RunId | null;
  text: string;
  /** The console line, once it has arrived. */
  lineId: number | null;
}

interface AgentTabs {
  /** Follow the agent's tabs: the Run tool window selects the tab the agent started last. */
  follow: boolean;
  /** Agent tabs with output the user has not seen. */
  unread: ReadonlySet<string>;
  ready: Readonly<Record<string, ReadyLine>>;
}

export const useAgentTabs = create<AgentTabs>(() => ({
  follow: true,
  unread: new Set(),
  ready: {},
}));

export function resetAgentTabs() {
  useAgentTabs.setState({ follow: true, unread: new Set(), ready: {} });
}

/** The agent tab started most recently, preferring running ones. */
function latestAgentSession(sessions: readonly RunSession[]): RunSession | undefined {
  const agents = sessions.filter((s) => startedByAgent(s.config));
  const live = agents.filter(isLive);
  return (live.length ? live : agents).reduce<RunSession | undefined>(
    (latest, s) => (!latest || s.startedAt >= latest.startedAt ? s : latest),
    undefined,
  );
}

/** Turns following on (selecting the agent's latest tab) or off. */
export function setFollowAgentTabs(follow: boolean) {
  useAgentTabs.setState({ follow });
  if (!follow) return;
  const latest = latestAgentSession(useRun.getState().sessions);
  if (latest) useRun.setState({ activeSession: latest.id });
}

/** The user picked a Run tab: picking another tab than the selected one pauses following. */
export function pickRunTab(id: string) {
  const { activeSession, sessions } = useRun.getState();
  // Another tab than the agent's newest keeps the user's choice; picking that one follows again.
  if (id !== activeSession && sessions.some((s) => startedByAgent(s.config)))
    useAgentTabs.setState({ follow: latestAgentSession(sessions)?.id === id });
  useRun.setState({ activeSession: id });
}

/** An agent started `sessionId`: followed, it stays selected; otherwise the user's tab `before` does. */
export function agentStarted(sessionId: string, before: string | null) {
  if (useAgentTabs.getState().follow && agentMayReveal()) return;
  const { sessions, activeSession } = useRun.getState();
  if (activeSession === sessionId && before && before !== sessionId && sessions.some((s) => s.id === before))
    useRun.setState({ activeSession: before });
}

/** What Follow knows of a call that ran something, to find its tab. */
export interface FollowedRun {
  command: string | null;
  startedMs: number | null;
  endedMs: number | null;
}

/** The agent tab a call ran in: its command's, else the one that started while the call ran, else the newest. */
export function followedSession(sessions: readonly RunSession[], call: FollowedRun): RunSession | undefined {
  const agents = sessions.filter((s) => startedByAgent(s.config));
  const command = call.command?.trim();
  const same = command ? agents.filter((s) => s.config.command.endsWith(command)) : [];
  if (same.length) return same.at(-1);
  // A call and its tab don't start at the same instant.
  const slack = 2_000;
  const during = agents.filter(
    (s) =>
      call.startedMs !== null &&
      s.startedAt >= call.startedMs - slack &&
      s.startedAt <= (call.endedMs ?? Number.POSITIVE_INFINITY) + slack,
  );
  return during.at(-1) ?? latestAgentSession(sessions);
}

/** Follow shows a run the agent made: its tab, in the Run tool window, without taking the focus. */
export function showFollowedRun(call: FollowedRun) {
  const session = followedSession(useRun.getState().sessions, call);
  if (session) useRun.setState({ activeSession: session.id });
  toolWindowService().show("run", false);
}

/** The newest console line with `text` (cleaned, trimmed), or `null`. */
export function findReadyLine(lines: readonly ConsoleLine[], text: string): number | null {
  const wanted = text.trim();
  if (!wanted) return null;
  // The agent waited for recent output: only the newest lines are searched.
  for (let i = lines.length - 1, n = 0; i >= 0 && n < 5000; i--, n++) {
    const line = lines[i]!;
    if (line.text.trim() === wanted) return line.id;
  }
  for (let i = lines.length - 1, n = 0; i >= 0 && n < 5000; i--, n++) {
    const line = lines[i]!;
    if (line.text.includes(wanted)) return line.id;
  }
  return null;
}

/** Records the line the agent's `pattern` matched in its tab `name`. */
export function markReadyLine(name: string, text: string) {
  const session = useRun
    .getState()
    .sessions.filter((s) => agentName(s.config) === name)
    .at(-1);
  if (!session) return;
  const lines = runtime(session.id)?.console.lines ?? [];
  useAgentTabs.setState((s) => ({
    ready: {
      ...s.ready,
      [session.id]: {
        runId: session.runId,
        text,
        lineId: findReadyLine(lines, text),
      },
    },
  }));
}

/** The console line id of the session's ready line, for its current run. */
export function readyLineOf(session: Pick<RunSession, "id" | "runId">, ready: AgentTabs["ready"]): number | null {
  const entry = ready[session.id];
  return entry && entry.runId === session.runId ? entry.lineId : null;
}

/** Keeps unread marks, pending ready lines and the agent's ready events in step with the Run sessions. */
export function watchAgentTabs(): () => void {
  const offRun = useRun.subscribe((s, prev) => {
    const tabs = useAgentTabs.getState();
    const unread = new Set(tabs.unread);
    if (s.versions !== prev.versions) {
      for (const session of s.sessions) {
        const id = session.id;
        if (id !== s.activeSession && s.versions[id] !== prev.versions[id] && startedByAgent(session.config))
          unread.add(id);
      }
    }
    if (s.activeSession) unread.delete(s.activeSession);
    for (const id of unread) if (!s.sessions.some((x) => x.id === id)) unread.delete(id);
    const unreadChanged = unread.size !== tabs.unread.size || [...unread].some((id) => !tabs.unread.has(id));
    let ready: Record<string, ReadyLine> | null = null;
    for (const [id, entry] of Object.entries(tabs.ready)) {
      if (!s.sessions.some((x) => x.id === id)) {
        ready ??= { ...tabs.ready };
        delete ready[id];
      } else if (entry.lineId === null && s.versions[id] !== prev.versions[id]) {
        const lineId = findReadyLine(runtime(id)?.console.lines ?? [], entry.text);
        if (lineId !== null) (ready ??= { ...tabs.ready })[id] = { ...entry, lineId };
      }
    }
    if (unreadChanged || ready)
      useAgentTabs.setState({ unread: unreadChanged ? unread : tabs.unread, ready: ready ?? tabs.ready });
  });
  const offReady = onIdeEvent("mcpAgentRunReady", (e) => markReadyLine(e.name, e.line));
  return () => {
    offRun();
    offReady();
  };
}
