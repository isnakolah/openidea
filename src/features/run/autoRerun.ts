/**
 * "Rerun Automatically" for test tabs (IDEA's auto-test): a delay after the last save of a
 * project file, every tab with the toggle on runs again: those of the place
 * the file is in. Jest / Vitest use their own watch mode.
 */
import { onEditorEvent } from "@/editor/api";
import { call, commands } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { useDebugRunSessions } from "@/workbench/contributions";
import { sameRunInstance } from "@/workbench/flutterDevices";
import { worktreeOfPath, type Place } from "./places";
import {
  baseConfigOf,
  isLive,
  isTabLaunching,
  liveDebugSessions,
  placeOfSession,
  rerunConfig,
  startRun,
  useRun,
  type RunSession,
} from "./store";

/** IDEA's "Set AutoTest Delay": 1–10 seconds, 3 by default. */
export const AUTO_TEST_DELAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const DELAY_KEY = "openidea.run.autoTestDelay";

export function autoTestDelay(): number {
  try {
    const stored = Number(globalThis.localStorage?.getItem(DELAY_KEY));
    return AUTO_TEST_DELAYS.includes(stored) ? stored : 3;
  } catch {
    return 3;
  }
}

export function setAutoTestDelay(seconds: number) {
  try {
    globalThis.localStorage?.setItem(DELAY_KEY, String(seconds));
  } catch {
    /* storage unavailable */
  }
}

export function toggleAutoRerun(sessionId: string) {
  useRun.setState((s) => ({
    sessions: s.sessions.map((x) => (x.id === sessionId ? { ...x, autoRerun: !x.autoRerun } : x)),
  }));
}

const busy = (s: RunSession) => isLive(s) || isTabLaunching(s.id);

/** The tab, or another instance of a configuration that doesn't allow parallel runs, is in the way. */
function blocked(session: RunSession): boolean {
  if (busy(session)) return true;
  const config = rerunConfig(session);
  if (config.allowParallel) return false;
  // Another place has its own run of the same configuration.
  const place = placeOfSession(session);
  return (
    useRun.getState().sessions.some((s) => sameRunInstance(s.config, config, [placeOfSession(s), place]) && busy(s)) ||
    liveDebugSessions(config.id, config, place).length > 0
  );
}

/** Resolves once `done` holds, checked after every change of the runs and debug sessions. */
function until(done: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (!done()) return;
      offRuns();
      offDebug();
      resolve();
    };
    const offRuns = useRun.subscribe(check);
    const offDebug = useDebugRunSessions.subscribe(check);
  });
}

/** What was saved in one place since its last automatic rerun. */
interface Saves {
  /** path → document */
  files: Map<string, number>;
  at: number;
  /** Bumped per save: a check or a wait that a later save overtook does nothing. */
  stamp: number;
  /** The last save that passed the syntax check. */
  checked: number;
  timer?: ReturnType<typeof setTimeout>;
}

/** The place a saved file belongs to; undefined for one no test is run again for. */
function placeOfSaved(path: string): Place | undefined {
  const project = useProject.getState().project;
  if (!project) return undefined;
  // A worktree may lie in a folder of the IDE's own.
  const worktree = worktreeOfPath(path);
  if (worktree !== null) return path.slice(worktree.length).includes("/.openidea/") ? undefined : worktree;
  if (path.includes("/.openidea/")) return undefined;
  const own = (project.workspace?.projects ?? [project.root]).some((root) => isSameOrInside(path, root));
  return own ? null : undefined;
}

export function watchSavesForAutoRerun(): () => void {
  /** Each place on its own: a file saved in a worktree says nothing about the project's tests. */
  const savesIn = new Map<Place, Saves>();

  const tabsOf = (place: Place) => useRun.getState().sessions.filter((s) => s.autoRerun && placeOfSession(s) === place);

  /** The tab still wants a run that includes the last save there (one started since has it already). */
  const stale = (id: string): RunSession | undefined =>
    useRun
      .getState()
      .sessions.find(
        (s) => s.id === id && s.autoRerun && s.startedAt < (savesIn.get(placeOfSession(s))?.at ?? -Infinity),
      );

  /** Tabs with a rerun under way: one worker each, so builds and launches never overlap. */
  const working = new Set<string>();

  async function rerun(id: string, saves: Saves) {
    if (working.has(id)) return;
    working.add(id);
    let tried = 0;
    // A later checked save gets its own turn; one still counting down will call again.
    while (saves.checked === saves.stamp && tried !== saves.checked) {
      const session = stale(id);
      if (!session) break;
      // As in IDEA, a running test is not stopped: it runs again once it ends.
      if (blocked(session)) {
        // oxlint-disable-next-line no-await-in-loop -- the run must end before the tab is looked at again
        await until(() => {
          const now = stale(id);
          return !now || !blocked(now);
        });
        continue;
      }
      tried = saves.checked;
      const root = useProject.getState().project?.root;
      const base = session.baseConfig && baseConfigOf(session);
      // No await between `blocked` and this call: another tab's worker sees this one launching.
      // oxlint-disable-next-line no-await-in-loop -- one launch at a time per tab
      await startRun(rerunConfig(session), id, base, {
        show: false,
        place: placeOfSession(session),
        unattended: () => useProject.getState().project?.root === root && !!stale(id),
      });
    }
    working.delete(id);
  }

  async function fire(place: Place, saves: Saves) {
    const at = saves.stamp;
    if (!tabsOf(place).length) return saves.files.clear();
    // As in IDEA, nothing runs while a changed file doesn't parse; the save that fixes it runs.
    const broken = await Promise.all(
      [...saves.files.values()].map((doc) =>
        call(commands.syntaxErrors(doc, null)).then(
          (r) => r.errors.length > 0,
          () => false, // no parser for the language, or the file was closed
        ),
      ),
    );
    if (at !== saves.stamp || broken.includes(true)) return;
    saves.files.clear();
    saves.checked = at;
    for (const s of tabsOf(place)) void rerun(s.id, saves);
  }

  const forget = () => {
    for (const saves of savesIn.values()) {
      clearTimeout(saves.timer);
      saves.stamp++;
    }
    savesIn.clear();
  };

  const off = onEditorEvent((e) => {
    // Only the editor's own saves: files a test run writes can't start the next one.
    if (e.type !== "docSaved") return;
    const place = placeOfSaved(e.path);
    if (place === undefined || !tabsOf(place).length) return;
    const saves = savesIn.get(place) ?? { files: new Map<string, number>(), at: 0, stamp: 0, checked: 0 };
    savesIn.set(place, saves);
    saves.files.set(e.path, e.doc);
    saves.at = Date.now();
    saves.stamp++;
    clearTimeout(saves.timer);
    saves.timer = setTimeout(() => void fire(place, saves), autoTestDelay() * 1000);
  });
  // Another project's tabs and files have nothing to do with the pending saves.
  const offProject = useProject.subscribe((s, prev) => {
    if (s.project?.root !== prev.project?.root) forget();
  });
  return () => {
    off();
    offProject();
    forget();
  };
}
