/**
 * IDEA's Welcome frame: while this window shows the Welcome screen it has the Welcome window's own,
 * smaller size; opening a project, a remote folder or LightEdit gives it its project size back.
 * The backend (`window_set_welcome`) keeps both sizes.
 */
import { commands, isTauri } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { hasMachineRoute } from "@/platform/tauriCore";
import { useStandaloneEditor } from "@/workbench/contributions";

/**
 * How long the Welcome screen shows before the window shrinks: Close Project with other windows
 * open closes the window right after, and the startup reopen may still start opening a project.
 */
export const SHRINK_DELAY_MS = 200;

type Shown = { project: unknown; lightEdit: boolean; openingPath: string | null };

/** Whether the workbench shows the Welcome screen (`Workbench`). */
export function showsWelcome(s: Shown, standaloneTitle: string | null): boolean {
  return !s.project && !s.lightEdit && s.openingPath === null && standaloneTitle === null;
}

/**
 * Tells the backend whenever the window starts or stops showing the Welcome screen. Leaving it
 * is reported at once, so the project opens at full size; showing it waits for `settled` (the
 * startup launch and reopen) and then for {@link SHRINK_DELAY_MS}.
 */
export function syncWelcomeWindowSize(settled: Promise<unknown>): () => void {
  if (!isTauri() || hasMachineRoute()) return () => {};
  let ready = false;
  let disposed = false;
  let reported: boolean | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const report = (welcome: boolean) => {
    if (disposed || welcome === reported) return;
    reported = welcome;
    void commands.windowSetWelcome(welcome).catch(console.warn);
  };
  const update = () => {
    clearTimeout(timer);
    const welcome = showsWelcome(useProject.getState(), useStandaloneEditor.getState().title);
    if (!welcome) report(false);
    else if (ready) timer = setTimeout(() => report(true), SHRINK_DELAY_MS);
  };
  const offProject = useProject.subscribe(update);
  const offStandalone = useStandaloneEditor.subscribe(update);
  void settled
    .catch(() => {})
    .then(() => {
      ready = true;
      update();
    });
  update();
  return () => {
    disposed = true;
    clearTimeout(timer);
    offProject();
    offStandalone();
  };
}
