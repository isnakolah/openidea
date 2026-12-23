/**
 * What the title bar's run control shows. The selected configuration is the one picked for the next
 * run; the one on top is whatever started running last, wherever it was started (the gutter, a test,
 * an agent, Run Anything). Run, Debug and Stop act on the one on top. When it stops, the newest
 * process still running takes its place, and with nothing running the selection comes back. One that
 * failed stays, so its exit code and log stay at hand until something else starts or is picked.
 * With a factory all of that is about the place of the open tab, until the person starts something in
 * another one, and what an agent starts stays beside it.
 */
import type { RunConfig, RunInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useDebugRunSessions, useWorkPlaces, type DebugRunSession } from "@/workbench/contributions";
import { startedByAgent } from "./agentConfig";
import { compoundChildren } from "./configs";
import { currentPlace, placeOfConfig, useHostRuns, worktreeAt, type Place } from "./places";
import { isLive, placeOfSession, showPlace, useRun, type RunSession } from "./store";

interface LiveRun {
  configId: string | null;
  startedAt: number;
  /** The worktree it runs in; unset or `null` for the project. */
  place?: Place;
  /** An agent's in a factory: it never comes to the top by itself. */
  beside?: boolean;
}

/** With a factory: whether an agent started it, and the person has not taken it over. */
const staysBeside = (s: Pick<RunSession, "owner" | "config">): boolean =>
  useWorkPlaces.getState().factory && (s.owner ? s.owner.kind !== "you" : startedByAgent(s.config));

/** Runs of the host no tab of this window shows; a start that waits has nothing to show yet. */
export function awayRuns(runs: readonly RunInfo[], sessions: readonly RunSession[]): RunInfo[] {
  return runs.filter(
    (r) =>
      r.running &&
      !sessions.some(
        (s) =>
          s.runId === r.id ||
          // Its tab is about to learn the id.
          (s.runId === null && isLive(s) && s.config.id === r.configId && placeOfSession(s) === worktreeAt(r.root)),
      ),
  );
}

/** What runs now: Run sessions (not commit checks), debug sessions, and the host's runs without a tab. */
export function liveRuns(
  sessions: readonly RunSession[],
  debug: readonly DebugRunSession[],
  hosts: readonly RunInfo[] = [],
): LiveRun[] {
  return [
    ...sessions
      .filter((s) => isLive(s) && !s.backgroundCheck)
      .map((s) => ({
        configId: s.config.id,
        startedAt: s.startedAt,
        place: placeOfSession(s),
        beside: staysBeside(s),
      })),
    ...debug
      .filter((s) => s.status !== "terminated")
      .map((s) => ({ configId: s.configId, startedAt: s.startedAt, place: placeOfConfig(s.config) })),
    ...awayRuns(hosts, sessions).map((r) => ({
      configId: r.configId,
      startedAt: r.startedMs ?? 0,
      place: worktreeAt(r.root),
      beside: !!r.owner && r.owner.kind !== "you",
    })),
  ];
}

/** Configurations whose latest Run session failed. */
export function failedRuns(sessions: readonly RunSession[]): Set<string> {
  const latest = new Map<string, RunSession>();
  for (const s of sessions) {
    if (s.backgroundCheck) continue;
    const seen = latest.get(s.config.id);
    if (!seen || s.startedAt >= seen.startedAt) latest.set(s.config.id, s);
  }
  return new Set([...latest].filter(([, s]) => s.status === "failed").map(([id]) => id));
}

/** `id` and, for a compound, the configurations it starts. */
function members(id: string, configs: readonly RunConfig[]): Set<string> {
  const config = configs.find((c) => c.id === id);
  return new Set([id, ...(config?.kind === "compound" ? compoundChildren(config, configs).map((c) => c.id) : [])]);
}

/** The configuration the run control shows. */
export function shownConfigId(
  topId: string | null,
  selectedId: string | null,
  configs: readonly RunConfig[],
  live: readonly LiveRun[],
  failed: ReadonlySet<string> = new Set(),
): string | null {
  if (topId === null) return selectedId;
  const own = members(topId, configs);
  if (live.some((r) => r.configId !== null && own.has(r.configId))) return topId;
  if (failed.has(topId)) return topId;
  const next = live
    .filter((r) => !r.beside && r.configId !== null && configs.some((c) => c.id === r.configId))
    .reduce<LiveRun | null>((a, r) => (!a || r.startedAt > a.startedAt ? r : a), null);
  return next?.configId ?? selectedId;
}

/** The configuration the run control shows, and the worktree it acts in. */
export interface Shown {
  id: string | null;
  place: Place;
}

function shownRun(
  state: Pick<
    ReturnType<typeof useRun.getState>,
    "topId" | "topPlace" | "place" | "selectedId" | "configs" | "sessions"
  >,
  debug: readonly DebugRunSession[],
  hosts: readonly RunInfo[],
): Shown {
  const { topId, topPlace, place, selectedId, configs, sessions } = state;
  const live = liveRuns(sessions, debug, hosts);
  const failedIn = (at: Place) => failedRuns(sessions.filter((s) => placeOfSession(s) === at));
  const liveIn = (at: Place) => live.filter((r) => (r.place ?? null) === at);
  // Started in another place: shown as long as it is there to be looked at, then this place again.
  const elsewhere = topPlace !== undefined && topPlace !== place;
  if (elsewhere && topId !== null) {
    const own = members(topId, configs);
    if (liveIn(topPlace).some((r) => r.configId !== null && own.has(r.configId)) || failedIn(topPlace).has(topId))
      return { id: topId, place: topPlace };
  }
  return { id: shownConfigId(elsewhere ? null : topId, selectedId, configs, liveIn(place), failedIn(place)), place };
}

export function useShownRun(): Shown {
  const topId = useRun((s) => s.topId);
  const topPlace = useRun((s) => s.topPlace);
  const place = useRun((s) => s.place);
  const selectedId = useRun((s) => s.selectedId);
  const configs = useRun((s) => s.configs);
  const sessions = useRun((s) => s.sessions);
  const debug = useDebugRunSessions((s) => s.sessions);
  const hosts = useHostRuns((s) => s.runs);
  return shownRun({ topId, topPlace, place, selectedId, configs, sessions }, debug, hosts);
}

export const currentShownRun = (): Shown =>
  shownRun(useRun.getState(), useDebugRunSessions.getState().sessions, useHostRuns.getState().runs);

export const useShownConfigId = (): string | null => useShownRun().id;

/**
 * Puts a running configuration on top without restarting it (a pick in the chooser's Running list).
 * `flash`: something started on its own, and the control says so once when it changes.
 * `at`: where it runs; left out, the place Run works in, or the one it runs in when it doesn't run here.
 */
export function putOnTop(configId: string, flash = false, at: Place | undefined = placeRunning(configId)) {
  const before = currentShownRun();
  // A child of the compound on top keeps the compound there.
  const { configs, place } = useRun.getState();
  if (before.place === at && before.id !== null && before.id !== configId && members(before.id, configs).has(configId))
    return;
  useRun.setState({ topId: configId, topPlace: at === place ? undefined : at });
  const now = currentShownRun();
  if (flash && (now.id !== before.id || now.place !== before.place))
    useRun.setState((s) => ({ topTurn: s.topTurn + 1 }));
}

function placeRunning(configId: string): Place {
  const { sessions, place } = useRun.getState();
  const own = liveRuns(sessions, useDebugRunSessions.getState().sessions, useHostRuns.getState().runs)
    .filter((r) => r.configId === configId)
    .sort((a, b) => b.startedAt - a.startedAt);
  if (!own.length || own.some((r) => (r.place ?? null) === place)) return place;
  return own[0]!.place ?? null;
}

/** Keeps the run control on the place of the open tab, or the one that is kept. */
export function followPlaces(): () => void {
  const sync = () => showPlace(currentPlace());
  const offs = [
    useWorkPlaces.subscribe(sync),
    useProject.subscribe((s, before) => {
      if (s.project?.root !== before.project?.root) sync();
    }),
  ];
  sync();
  return () => offs.forEach((off) => off());
}

/**
 * Brings whatever starts to the top. A start is a Run or debug session entering "starting": a new
 * launch, or a finished one launched again; a process found running when the IDE opens is not one.
 */
export function followRuns(): () => void {
  let previous = new Map<string, string | undefined>();
  const snapshot = () =>
    new Map<string, string | undefined>([
      ...useRun
        .getState()
        .sessions.filter((s) => !s.backgroundCheck)
        .map((s): [string, string | undefined] => [`run:${s.id}`, s.status]),
      ...useDebugRunSessions.getState().sessions.map((s): [string, string | undefined] => [`debug:${s.id}`, s.status]),
    ]);
  const startOf = (key: string): { id: string; place: Place } | null => {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (kind === "run") {
      const session = useRun.getState().sessions.find((s) => s.id === id);
      return session && !staysBeside(session) ? { id: session.config.id, place: placeOfSession(session) } : null;
    }
    const session = useDebugRunSessions.getState().sessions.find((s) => String(s.id) === id);
    return session?.configId ? { id: session.configId, place: placeOfConfig(session.config) } : null;
  };
  const check = () => {
    const now = snapshot();
    const started = [...now].filter(([key, status]) => status === "starting" && previous.get(key) !== "starting");
    previous = now;
    const { configs } = useRun.getState();
    // The last one listed is the newest: sessions are appended as they start.
    const start = started
      .map(([key]) => startOf(key))
      .filter((s) => s !== null && configs.some((c) => c.id === s.id))
      .at(-1);
    if (start) putOnTop(start.id, true, start.place);
  };
  previous = snapshot();
  const runs = useRun.subscribe((s, prev) => {
    // Selecting a configuration brings it back to the top, however it was selected.
    if (s.place === prev.place && s.selectedId !== prev.selectedId && s.topId !== null)
      useRun.setState({ topId: null, topPlace: undefined });
    if (s.sessions !== prev.sessions) check();
  });
  const debug = useDebugRunSessions.subscribe((s, prev) => {
    if (s.sessions !== prev.sessions) check();
  });
  return () => {
    runs();
    debug();
  };
}
