/**
 * Everything the title bar can stop: Run sessions, debug sessions and the running build, as one
 * list. The run control takes those of the configuration on top; the others are counted beside it and
 * listed first in the chooser.
 */
import { executeAction, getAction } from "@/platform/actions";
import { create } from "zustand";
import { useContextKeys } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { toolWindowService, useDebugRunSessions, type DebugRunSession } from "@/workbench/contributions";
import { agentTask, startedByAgent } from "./agentConfig";
import { runAgent } from "./agentRuns";
import { compoundChildren } from "./configs";
import { isLive, rerunSession, stopSession, useRun, type RunSession } from "./store";
import { useShownConfigId } from "./top";
import { useWebApps, type WebApp } from "./webApp";

const BUILD_PROCESS = "build";

export interface RunProcess {
  key: string;
  name: string;
  /** Null for a build, or a debug session no configuration started. */
  configId: string | null;
  status: "starting" | "running" | "paused" | "stopping";
  debug: boolean;
  /** Null for a build. */
  startedAt: number | null;
  /** The Run session, for its console and test results. */
  session?: RunSession;
  /** Where its app runs; only an answered one is worth opening. */
  url: string | null;
  answered: boolean;
  /** "Started by Claude Code · Check the cache"; null for what the user started. */
  startedBy: string | null;
  /** "started by Claude Code", short enough for a row. */
  agent: string | null;
  /** The status dot: the agent's colour, amber for tests, green otherwise. */
  color: string;
  rerun: (() => void) | null;
  stop: () => void;
}

/** Shows a session's output in the Run tool window. */
export function showRunConsole(sessionId: string) {
  useRun.setState({ activeSession: sessionId });
  toolWindowService().show("run", true);
}

/** "Started by Claude Code · Check the cache" for a session an agent started, else null. */
export function startedByText(session: RunSession): string | null {
  if (!startedByAgent(session.config)) return null;
  const name = runAgent(session.config)?.name;
  const title = agentTask(session.config)?.title;
  return [name ? tx`Started by ${name}` : tx("Started by an agent"), title].filter(Boolean).join(" · ");
}

function agentText(session: RunSession): string | null {
  const agent = runAgent(session.config);
  if (!agent) return null;
  return agent.name ? tx`started by ${agent.name}` : tx("started by an agent");
}

function dotColor(session: RunSession): string {
  return runAgent(session.config)?.color ?? (session.config.isTest ? "var(--warning)" : "var(--success)");
}

/** Live processes, oldest first; commit checks have their own progress and are left out. */
export function runProcesses(
  sessions: readonly RunSession[],
  debug: readonly DebugRunSession[],
  apps: Readonly<Record<string, WebApp>>,
  building: boolean,
  /** `configId\u0000processId` of debuggers attached to a process Run started: that process is listed once. */
  attached: ReadonlySet<string> = new Set(),
): RunProcess[] {
  const list: RunProcess[] = [
    ...sessions
      .filter((s) => isLive(s) && !s.backgroundCheck)
      .filter((s) => s.runId === null || !attached.has(`${s.config.id}\u0000${s.runId}`))
      .map((s): RunProcess => ({
        key: `run:${s.id}`,
        name: s.config.name,
        configId: s.config.id,
        status: s.status === "starting" || s.status === "stopping" ? s.status : "running",
        debug: false,
        startedAt: s.startedAt,
        session: s,
        url: apps[s.id]?.url ?? null,
        answered: !!apps[s.id]?.answered,
        startedBy: startedByText(s),
        agent: agentText(s),
        color: dotColor(s),
        rerun: () => rerunSession(s.id),
        stop: () => void stopSession(s.id),
      })),
    ...debug
      .filter((s) => s.status !== "terminated")
      .map((s): RunProcess => {
        const app = Object.values(apps).find((a) => s.configId !== null && a.configId === s.configId);
        return {
          key: `debug:${s.id}`,
          name: s.name,
          configId: s.configId,
          status: s.paused ? "paused" : s.status === "starting" || s.status === "stopping" ? s.status : "running",
          debug: true,
          startedAt: s.startedAt,
          url: app?.url ?? null,
          answered: !!app?.answered,
          startedBy: null,
          agent: null,
          color: "var(--success)",
          rerun: s.rerun,
          stop: s.stop,
        };
      }),
  ].sort((a, b) => a.startedAt! - b.startedAt!);
  if (building && getAction("build.stop"))
    list.push({
      key: BUILD_PROCESS,
      name: tx("Build"),
      configId: null,
      status: "running",
      debug: false,
      startedAt: null,
      url: null,
      answered: false,
      startedBy: null,
      agent: null,
      color: "var(--success)",
      rerun: null,
      stop: () => void executeAction("build.stop"),
    });
  return list;
}

export function useRunProcesses(): RunProcess[] {
  const sessions = useRun((s) => s.sessions);
  const debug = useDebugRunSessions((s) => s.sessions);
  const apps = useWebApps((s) => s.apps);
  const services = useDebugRunSessions((s) => s.serviceSessions);
  const building = useContextKeys((s) => !!s["build.running"]);
  const attached = new Set(
    services
      .filter((d) => d.status !== "terminated" && d.processId !== null)
      .map((d) => `${d.config.id}\u0000${d.processId}`),
  );
  return runProcesses(sessions, debug, apps, building, attached);
}

/** Launches the run control started whose session doesn't exist yet (before-launch tasks). */
export const usePendingLaunches = create<{ pending: readonly { configId: string | null; debug: boolean }[] }>(() => ({
  pending: [],
}));

/** The processes the run control itself doesn't show: not those of the configuration on top, nor its compound's. */
export function useOtherProcesses(): RunProcess[] {
  const configs = useRun((s) => s.configs);
  const selectedId = useShownConfigId();
  const processes = useRunProcesses();
  // The build a launch waits for is that launch: the control says "Building…".
  const launching = usePendingLaunches((s) => s.pending.some((l) => l.configId === selectedId));
  const selected = configs.find((c) => c.id === selectedId);
  const own = new Set([
    selectedId,
    ...(selected?.kind === "compound" ? compoundChildren(selected, configs).map((c) => c.id) : []),
  ]);
  return processes.filter((p) =>
    p.configId === null ? !(launching && p.key === BUILD_PROCESS) : !own.has(p.configId),
  );
}
