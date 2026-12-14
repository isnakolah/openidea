/**
 * Showing another checkout of this window's project (a worktree, or back to the main one), as
 * a branch switch would. On the desktop each open checkout has a window of its own in the
 * frame, with its own tabs, terminals, runs and browser, and the frame swaps to the one asked
 * for, already rendered: nothing on screen is rebuilt, and this window goes on working behind
 * it. Elsewhere (a remote project, the web) this window moves to the checkout in place, the one
 * it leaves going on in the background.
 */
import { executeAction } from "@/platform/actions";
import { beginCheckoutSwitch } from "@/platform/checkoutSwitch";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";
import { basename, setCheckoutSwitch, useProject } from "@/platform/project";
import { isRemoteWindow } from "@/platform/remote";
import { maybeEditorService } from "./contributions";
import { upsertTask } from "./tasks";

const SWITCH_TASK = "workbench.checkoutSwitch";
/** How long a switch waits for the other checkout's tabs before it shows what is there. */
const TABS_WAIT_MS = 800;
/** How long a checkout's window may take to come up before the status bar mentions the switch. */
const OPENING_NOTICE_MS = 250;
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

/** Whether each checkout of this window's project has a window of its own in the frame. */
export function checkoutsHaveWindows(): boolean {
  return isTauri() && !isRemoteWindow() && !useProject.getState().lightEdit;
}

/** What a checkout's window does when the frame is about to show it: an action and its argument. */
export interface CheckoutArrival {
  action: string;
  arg?: unknown;
}

/**
 * How a checkout came to be shown: this window opened it (`here`), or the frame swapped to the
 * checkout's own window and this one is behind it now (`there`); false when it is not shown.
 */
export type CheckoutShown = false | "here" | "there";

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
 * Shows checkout `path`; `target` names it while a switch in place runs (a branch, else the
 * folder). `arrival` is what the checkout's own window does before the frame shows it; when
 * this window moves to the checkout itself, `whenOpen` runs once it is open instead. False
 * when the checkout is not shown afterwards (the user cancelled Trust Project, or it is gone).
 */
export async function switchCheckout(
  path: string,
  target = basename(path),
  whenOpen?: () => Promise<unknown>,
  arrival?: CheckoutArrival,
): Promise<CheckoutShown> {
  if (isOpenHere(path)) return "here";
  if (checkoutsHaveWindows()) {
    const then = arrival ? { action: arrival.action, arg: JSON.stringify(arrival.arg ?? null) } : null;
    // A checkout that has its window is shown at once. One that opens now takes a moment,
    // out of sight: the status bar says so, and what is on screen stays as it is.
    const title = tx`Switching to ${target}…`;
    const task = { id: SWITCH_TASK, title, message: null, fraction: null };
    const slow = setTimeout(() => upsertTask({ ...task, done: false }), OPENING_NOTICE_MS);
    try {
      return (await call(commands.checkoutShow(path, then))) ? "there" : false;
    } finally {
      clearTimeout(slow);
      upsertTask({ ...task, done: true });
    }
  }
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
    return "here";
  } finally {
    endSwitching();
  }
}
