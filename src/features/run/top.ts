/**
 * What the title bar's run control shows. The selected configuration is the one picked for the next
 * run; the one on top is whatever started running last, wherever it was started (the gutter, a test,
 * an agent, Run Anything). Run, Debug and Stop act on the one on top. When it stops, the newest
 * process still running takes its place, and with nothing running the selection comes back. One that
 * failed stays, so its exit code and log stay at hand until something else starts or is picked.
 */
import type { RunConfig } from "@/platform/ipc";
import { useDebugRunSessions, type DebugRunSession } from "@/workbench/contributions";
import { compoundChildren } from "./configs";
import { isLive, useRun, type RunSession } from "./store";

interface LiveRun {
  configId: string | null;
  startedAt: number;
}

/** What runs now: Run sessions (not commit checks) and debug sessions. */
export function liveRuns(sessions: readonly RunSession[], debug: readonly DebugRunSession[]): LiveRun[] {
  return [
    ...sessions
      .filter((s) => isLive(s) && !s.backgroundCheck)
      .map((s) => ({ configId: s.config.id, startedAt: s.startedAt })),
    ...debug.filter((s) => s.status !== "terminated").map((s) => ({ configId: s.configId, startedAt: s.startedAt })),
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
    .filter((r) => r.configId !== null && configs.some((c) => c.id === r.configId))
    .reduce<LiveRun | null>((a, r) => (!a || r.startedAt > a.startedAt ? r : a), null);
  return next?.configId ?? selectedId;
}

export function useShownConfigId(): string | null {
  const topId = useRun((s) => s.topId);
  const selectedId = useRun((s) => s.selectedId);
  const configs = useRun((s) => s.configs);
  const sessions = useRun((s) => s.sessions);
  const debug = useDebugRunSessions((s) => s.sessions);
  return shownConfigId(topId, selectedId, configs, liveRuns(sessions, debug), failedRuns(sessions));
}

export function currentShownConfigId(): string | null {
  const { topId, selectedId, configs, sessions } = useRun.getState();
  return shownConfigId(
    topId,
    selectedId,
    configs,
    liveRuns(sessions, useDebugRunSessions.getState().sessions),
    failedRuns(sessions),
  );
}

/**
 * Puts a running configuration on top without restarting it (a pick in the chooser's Running list).
 * `flash`: something started on its own, and the control says so once when it changes.
 */
export function putOnTop(configId: string, flash = false) {
  const before = currentShownConfigId();
  // A child of the compound on top keeps the compound there.
  const { configs } = useRun.getState();
  if (before !== null && before !== configId && members(before, configs).has(configId)) return;
  useRun.setState({ topId: configId });
  if (flash && currentShownConfigId() !== before) useRun.setState((s) => ({ topTurn: s.topTurn + 1 }));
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
  const configOf = (key: string) => {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (kind === "run") return useRun.getState().sessions.find((s) => s.id === id)?.config.id ?? null;
    return useDebugRunSessions.getState().sessions.find((s) => String(s.id) === id)?.configId ?? null;
  };
  const check = () => {
    const now = snapshot();
    const started = [...now].filter(([key, status]) => status === "starting" && previous.get(key) !== "starting");
    previous = now;
    const { configs } = useRun.getState();
    // The last one listed is the newest: sessions are appended as they start.
    const configId = started
      .map(([key]) => configOf(key))
      .filter((id): id is string => id !== null && configs.some((c) => c.id === id))
      .at(-1);
    if (configId) putOnTop(configId, true);
  };
  previous = snapshot();
  const runs = useRun.subscribe((s, prev) => {
    // Selecting a configuration brings it back to the top, however it was selected.
    if (s.selectedId !== prev.selectedId && s.topId !== null) useRun.setState({ topId: null });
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
