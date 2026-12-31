/**
 * Everything the title bar can stop: Run sessions, debug sessions and the running build, as one
 * list. The run control takes those of the configuration on top; the others are counted beside it and
 * listed first in the chooser.
 */
import { executeAction, getAction } from "@/platform/actions";
import { create } from "zustand";
import { useContextKeys } from "@/platform/context";
import { tx } from "@/platform/i18n";
import type { RunConfig, RunId, RunInfo, RunOwner } from "@/platform/ipc";
import {
  notifications,
  toolWindowService,
  useDebugRunSessions,
  useWorkPlaces,
  type DebugRunSession,
} from "@/workbench/contributions";
import { agentTask, startedByAgent } from "./agentConfig";
import { runAgent } from "./agentRuns";
import { compoundChildren, configLabel } from "./configs";
import { ownerOf, starterOf } from "./owner";
import { placeName, placeOfConfig, useHostRuns, waitsInLine, worktreeAt, type Place } from "./places";
import {
  attachRun,
  isLive,
  placeOfSession,
  rerunSession,
  stopSession,
  stopWithoutTab,
  useRun,
  type RunSession,
} from "./store";
import { awayRuns, shownKey, useShownRun } from "./top";
import { useWebApps, type WebApp } from "./webApp";

const BUILD_PROCESS = "build";

export interface RunProcess {
  key: string;
  name: string;
  /** Null for a build, or a debug session no configuration started. */
  configId: string | null;
  /** "waiting": it stands in line until there is room for it. */
  status: "starting" | "waiting" | "running" | "paused" | "stopping";
  debug: boolean;
  /** Null for a build. */
  startedAt: number | null;
  /** The Run session, for its console and test results. */
  session?: RunSession;
  /** The host's id of a run no tab of this window shows yet. */
  away?: RunId;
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
  /** The folder it belongs to; unset for the project's own. */
  root?: string | null;
  owner?: RunOwner | null;
  port?: number | null;
}

/** The worktree a process works in; `null` in the project. */
export const placeOfProcess = (process: Pick<RunProcess, "root">): Place => worktreeAt(process.root);

/** Gives up a start that waits for room. */
export function doNotStart(session: RunSession) {
  void stopSession(session.id);
  sayNotStarted(session.config.name);
}

/** The same for a start no tab of this window shows. */
export async function giveUp(id: RunId, name: string) {
  if (await stopWithoutTab(id)) sayNotStarted(name);
}

function sayNotStarted(name: string) {
  notifications().notify({
    group: "run",
    level: "info",
    title: tx`${name} will not start.`,
    // The list of limits says the same with this key.
    key: `run.notStarted:${name}`,
  });
}

/** With a factory, stopping an agent's run is said once: whoever started it learns it was the person. */
export function sayStopped(name: string, place: Place, owner: RunOwner) {
  if (!useWorkPlaces.getState().factory || owner.kind === "you") return;
  const where = placeName(place);
  const who = starterOf(owner);
  notifications().notify({
    group: "run",
    level: "info",
    title: !who
      ? tx`${name} in ${where} is stopped. The agent is told.`
      : owner.role
        ? tx`${name} in ${where} is stopped. The ${who} is told.`
        : tx`${name} in ${where} is stopped. ${who} is told.`,
    key: `run-stopped-${where}-${name}`,
  });
}

/** The person's Stop of a run with a tab, wherever it is pressed. A second one kills. */
export async function stopRun(session: RunSession): Promise<void> {
  if (isWaiting(session, useHostRuns.getState().runs)) return doNotStart(session);
  if (isLive(session) && session.status !== "stopping")
    sayStopped(session.config.name, placeOfSession(session), ownerOf(session));
  await stopSession(session.id);
}

/** The person's Stop of a run no tab of this window shows. */
export function stopAway({ id, name, root, owner }: RunInfo) {
  sayStopped(name, worktreeAt(root), owner ?? ownerOf(undefined));
  void stopWithoutTab(id);
}

/** Whether `session` is a start that stands in line. */
export const isWaiting = (session: RunSession, hosts: readonly RunInfo[]): boolean =>
  session.status === "starting" && waitsInLine(hosts, session.config.id, placeOfSession(session));

/** Shows a session's output in the Run tool window. */
export function showRunConsole(sessionId: string) {
  useRun.setState({ activeSession: sessionId });
  toolWindowService().show("run", true);
}

/** The output of a run, which gets its tab first when it has none, or the debugger of one without a console. */
export function showOutput({ session, away, debug }: RunProcess) {
  if (session) showRunConsole(session.id);
  else if (away !== undefined) void attachRun(away).then((attached) => attached && showRunConsole(attached.id));
  else if (debug) toolWindowService().show("debug", true);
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
  /** What the host says runs and waits, in all places. */
  hosts: readonly RunInfo[] = [],
  /** The configurations, to tell same-named ones apart by their module. */
  configs: readonly RunConfig[] = [],
): RunProcess[] {
  const list: RunProcess[] = [
    ...sessions
      .filter((s) => isLive(s) && !s.backgroundCheck)
      .filter((s) => s.runId === null || !attached.has(`${s.config.id}\u0000${s.runId}`))
      .map((s): RunProcess => ({
        key: `run:${s.id}`,
        name: configLabel(s.config, configs),
        configId: s.config.id,
        status: isWaiting(s, hosts)
          ? "waiting"
          : s.status === "starting" || s.status === "stopping"
            ? s.status
            : "running",
        debug: false,
        startedAt: s.startedAt,
        session: s,
        url: apps[s.id]?.url ?? null,
        answered: !!apps[s.id]?.answered,
        startedBy: startedByText(s),
        agent: agentText(s),
        color: dotColor(s),
        rerun: () => rerunSession(s.id),
        stop: () => void stopRun(s),
        root: s.root,
        owner: s.owner,
        port: s.port,
      })),
    ...awayRuns(hosts, sessions).map((r): RunProcess => ({
      key: `away:${r.id}`,
      away: r.id,
      name: r.name,
      configId: r.configId,
      status: "running",
      debug: false,
      startedAt: r.startedMs ?? 0,
      url: null,
      answered: false,
      startedBy: null,
      agent: null,
      color: "var(--success)",
      rerun: () => void attachRun(r.id).then((session) => session && rerunSession(session.id)),
      stop: () => stopAway(r),
      root: r.root,
      owner: r.owner,
      port: r.port,
    })),
    ...debug
      .filter((s) => s.status !== "terminated")
      .map((s): RunProcess => {
        const place = placeOfConfig(s.config);
        const app = Object.values(apps).find(
          (a) => s.configId !== null && a.configId === s.configId && a.place === place,
        );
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
          root: place,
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
  const hosts = useHostRuns((s) => s.runs);
  const configs = useRun((s) => s.configs);
  const attached = new Set(
    services
      .filter((d) => d.status !== "terminated" && d.processId !== null)
      .map((d) => `${d.config.id}\u0000${d.processId}`),
  );
  return runProcesses(sessions, debug, apps, building, attached, hosts, configs);
}

interface PendingLaunch {
  configId: string | null;
  debug: boolean;
  /** The worktree it will run in; unset or `null` for the project. */
  place?: Place;
  /** It waits for "Build Before Every Run". */
  builds?: boolean;
}

/** Launches whose session doesn't exist yet: before-launch tasks run first. */
export const usePendingLaunches = create<{ pending: readonly PendingLaunch[] }>(() => ({ pending: [] }));

/** The processes the run control itself doesn't show: not those of the configuration on top, nor its compound's. */
export function useOtherProcesses(): RunProcess[] {
  const configs = useRun((s) => s.configs);
  const factory = useWorkPlaces((s) => s.factory);
  const shown = useShownRun();
  const { id: selectedId, place } = shown;
  const processes = useRunProcesses();
  // Another run of the same configuration is one of the others.
  const onTop = shownKey(processes, shown);
  // The build a launch waits for is that launch: the control says "Building…".
  const launching = usePendingLaunches((s) => s.pending.some((l) => l.configId === selectedId));
  const selected = configs.find((c) => c.id === selectedId);
  const own = new Set(selected?.kind === "compound" ? compoundChildren(selected, configs).map((c) => c.id) : []);
  // With a factory Build says that it runs itself, and what waits runs nowhere yet.
  if (factory)
    return processes.filter(
      (p) =>
        p.key !== BUILD_PROCESS &&
        p.status !== "waiting" &&
        p.key !== onTop &&
        !(p.configId !== null && own.has(p.configId) && placeOfProcess(p) === place),
    );
  return processes.filter((p) =>
    p.configId === null ? !(launching && p.key === BUILD_PROCESS) : p.key !== onTop && !own.has(p.configId),
  );
}
