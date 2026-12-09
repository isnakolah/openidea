/**
 * Switching this window to another checkout of its project (a worktree, or back to the main
 * one) in place, as a branch switch would. The checkout it leaves keeps working in the
 * background: its runs, terminals, debug sessions, agents and unsaved edits come back when the
 * window does. A window that shows the target lets go of it first, so a checkout is in one
 * window at a time.
 */
import { executeAction } from "@/platform/actions";
import { beginCheckoutSwitch } from "@/platform/checkoutSwitch";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";
import { basename, setCheckoutSwitch, useProject } from "@/platform/project";
import { maybeEditorService } from "./contributions";
import { upsertTask } from "./tasks";

const SWITCH_TASK = "workbench.checkoutSwitch";
/** How long a switch waits for the other checkout's tabs before it shows what is there. */
const TABS_WAIT_MS = 800;
/** How long a switch waits for another window to let go of the checkout. */
const RELEASE_WAIT_MS = 20_000;

const normalized = (p: string) => p.replace(/[\\/]+$/, "");

/** Whether `path` is this window's project or one of its workspace's projects. */
export function isOpenHere(path: string): boolean {
  const project = useProject.getState().project;
  if (!project) return false;
  const want = normalized(path);
  return [project.root, ...(project.workspace?.projects ?? [])].some((p) => normalized(p) === want);
}

/** Resolves once the editor shows tabs again after a switch, or after `TABS_WAIT_MS` (none were saved). */
function whenTabsReturn(): Promise<void> {
  const until = Date.now() + TABS_WAIT_MS;
  return new Promise((resolve) => {
    const check = () => {
      if ((maybeEditorService()?.openTabs?.().length ?? 0) > 0 || Date.now() >= until) resolve();
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

/** Resolves once no other window shows `path` (it let go of it), or after `RELEASE_WAIT_MS`. */
async function whenReleased(path: string): Promise<void> {
  const want = normalized(path);
  const until = Date.now() + RELEASE_WAIT_MS;
  while (Date.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- polls the other window's switch
    const open = await call(commands.windowOpenProjects()).catch(() => null);
    if (!open || !open.some((p) => !p.current && !p.remote && normalized(p.root) === want)) return;
    // oxlint-disable-next-line no-await-in-loop -- polls the other window's switch
    await new Promise((r) => setTimeout(r, 150));
  }
}

/**
 * Shows a switch to `target` under way: the editor dims what it shows and the status bar has
 * the progress. The returned function ends it.
 */
export function showSwitching(target: string): () => void {
  const end = beginCheckoutSwitch(target);
  const title = tx`Switching to ${target}…`;
  upsertTask({ id: SWITCH_TASK, title, message: null, fraction: null, done: false });
  return () => {
    end();
    upsertTask({ id: SWITCH_TASK, title, message: null, fraction: null, done: true });
  };
}

/**
 * Moves this window to checkout `path` in place; `target` names it while the switch runs (a
 * branch, else the folder). `whenOpen` runs once it is open, before the switch shows as done.
 * True when the window shows `path` afterwards; false when the user cancelled (Trust Project).
 */
export async function switchCheckout(
  path: string,
  target = basename(path),
  whenOpen?: () => Promise<unknown>,
): Promise<boolean> {
  if (isOpenHere(path)) return true;
  const endSwitching = showSwitching(target);
  try {
    if (isTauri() && (await commands.windowReleaseCheckout(path).catch(() => false))) await whenReleased(path);
    await call(commands.projectPrepareCheckoutSwitch()).catch(() => undefined);
    setCheckoutSwitch(true);
    try {
      await executeAction("file.openProjectPath", { path, newWindow: false });
    } finally {
      setCheckoutSwitch(false);
    }
    if (!isOpenHere(path)) return false;
    await whenOpen?.();
    await whenTabsReturn();
    return true;
  } finally {
    endSwitching();
  }
}
