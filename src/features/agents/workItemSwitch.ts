/**
 * Switching the window between work items (IntelliJ's Open Task, driven by agent work): the
 * window moves to the item's place on disk, its worktree or the checkout on its branch, and
 * the Agent panel shows the item's session. Opening only the chat, or the item in a new
 * window, are the other two ways.
 */
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { beginCheckoutSwitch } from "@/platform/checkoutSwitch";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { basename, setCheckoutSwitch, useProject } from "@/platform/project";
import { maybeEditorService, notifications } from "@/workbench/contributions";
import { ask } from "@/workbench/messages";
import { upsertTask } from "@/workbench/tasks";
import { openTask, useAgents } from "./store";
import { setPreviousItem, useWorkItemUi, workItemsNow } from "./workItemState";
import { currentWorkItem, itemOfTask, leadTask, samePath, type WorkItem } from "./workItems";

/** `workspace` moves the window into the item; `chat` only shows its session; `window` opens it in a new window. */
export type SwitchMode = "workspace" | "chat" | "window";

const LOAD_TIMEOUT_MS = 20_000;
/** How long a switch waits for the other checkout's tabs before it shows what is there. */
const TABS_WAIT_MS = 800;
const SWITCH_TASK = "agents.checkoutSwitch";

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

/**
 * Shows a switch to `target` under way: the editor dims what it shows and the status bar has
 * the progress. The returned function ends it.
 */
function showSwitching(target: string): () => void {
  const end = beginCheckoutSwitch(target);
  const title = tx`Switching to ${target}…`;
  upsertTask({
    id: SWITCH_TASK,
    title,
    message: null,
    fraction: null,
    done: false,
  });
  return () => {
    end();
    upsertTask({ id: SWITCH_TASK, title, message: null, fraction: null, done: true });
  };
}

/** Resolves once this window's agent store lists `task` (after a project switch reconnects it). */
function whenTaskLoaded(task: string): Promise<boolean> {
  const ready = (s: ReturnType<typeof useAgents.getState>) => s.loaded && s.tasks.has(task);
  if (ready(useAgents.getState())) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop();
      resolve(false);
    }, LOAD_TIMEOUT_MS);
    const stop = useAgents.subscribe((s) => {
      if (!ready(s)) return;
      clearTimeout(timer);
      stop();
      resolve(true);
    });
  });
}

/** Whether `path` is already one of this window's roots. */
function isOpenHere(path: string): boolean {
  const project = useProject.getState().project;
  if (!project) return false;
  if (samePath(project.root, path)) return true;
  return (project.workspace?.projects ?? []).some((p) => samePath(p, path));
}

/** The branch the window's checkout is on, null when unknown or detached. */
async function checkoutBranch(): Promise<string | null> {
  try {
    return (await call(commands.vcsBranchInfo(null))).head ?? null;
  } catch {
    return null;
  }
}

async function uncommittedCount(): Promise<number> {
  try {
    return (await call(commands.vcsStatus())).length;
  } catch {
    return 0;
  }
}

/**
 * Puts the checkout on `branch` for a session working in it: checks out directly when nothing is
 * uncommitted, otherwise asks first and shelves the changes.
 */
async function moveCheckoutTo(branch: string): Promise<"moved" | "stayed" | "cancelled"> {
  const current = await checkoutBranch();
  if (!current || current === branch) return "stayed";
  const changes = await uncommittedCount();
  if (changes > 0) {
    const { button } = await ask({
      title: tx`Switch to ${branch}?`,
      body:
        changes === 1
          ? tx`You have 1 uncommitted change on ${current}. That work item uses your checkout, so it needs to move out of the way.`
          : tx`You have ${changes} uncommitted changes on ${current}. That work item uses your checkout, so they need to move out of the way.`,
      buttons: [{ id: "shelve", label: tx("Shelve and Switch"), primary: true }],
    });
    if (button !== "shelve") return "cancelled";
    await executeAction("vcs.shelveSilently");
  }
  await executeAction("vcs.log.checkoutBranch", { branch: { name: branch, remote: false } });
  return (await checkoutBranch()) === branch ? "moved" : "stayed";
}

function rememberLeaving(current: WorkItem | null, target: WorkItem) {
  const lead = current ? leadTask(current) : undefined;
  if (current && lead && current.id !== target.id) setPreviousItem({ id: current.id, key: current.key, task: lead.id });
}

const itemLabel = (item: Pick<WorkItem, "key" | "title">) => item.key || item.title;

/** Moves this window into `item` (or `mode` says otherwise) and shows `task`, else the item's lead session. */
export async function switchToWorkItem(item: WorkItem, mode: SwitchMode = "workspace", task?: AgentTask) {
  const session = task ?? leadTask(item);
  if (!session) return;
  if (mode === "chat") {
    openTask(session.id);
    return;
  }
  const place = session.cwd;
  if (mode === "window") {
    if (place && !isOpenHere(place)) await executeAction("file.openProjectPath", { path: place, newWindow: true });
    else openTask(session.id);
    return;
  }
  const s = useAgents.getState();
  const current = currentWorkItem(workItemsNow(), useProject.getState().project?.root, s.docked);
  const moved: string[] = [];
  if (place && !isOpenHere(place)) {
    // The window stays and swaps in place: the chat moves at once, the editor dims what it shows
    // until the other checkout's tabs return, and the status bar shows the progress.
    const previousChat = s.sessionLocation === "toolWindow" ? s.docked : null;
    if (s.sessionLocation === "toolWindow") openTask(session.id, { focus: false });
    const endSwitching = showSwitching(session.branch ?? item.branch ?? basename(place));
    try {
      // The agents keep running across the switch: the backend hands them to the folder opened
      // here, and keeps the checkout left warm for a switch back.
      await call(commands.agentPrepareSwitch()).catch(() => undefined);
      setCheckoutSwitch(true);
      try {
        await executeAction("file.openProjectPath", { path: place, newWindow: false });
      } finally {
        setCheckoutSwitch(false);
      }
      // Cancelled (Trust Project, unsaved changes) or opened elsewhere: this window stays where it was.
      if (!isOpenHere(place)) {
        if (previousChat && previousChat !== session.id) openTask(previousChat, { focus: false });
        return;
      }
      moved.push(place);
      if (!(await whenTaskLoaded(session.id))) return;
      await whenTabsReturn();
    } finally {
      endSwitching();
    }
  } else if (session.isolation === "local" && session.branch) {
    const outcome = await moveCheckoutTo(session.branch);
    if (outcome === "cancelled") return;
    if (outcome === "moved") moved.push(session.branch);
  }
  rememberLeaving(current, item);
  openTask(session.id);
  if (!moved.length) return;
  const previous = useWorkItemUi.getState().previous;
  const branch = session.branch ?? item.branch;
  const key = itemLabel(item);
  const back = previous && previous.id !== item.id ? previous.key || tx("the previous work item") : null;
  notifications().notify({
    level: "info",
    group: "vcs",
    key: "agents.switchWorkItem",
    title: branch ? tx`Switched to ${key} · ${branch}` : tx`Switched to ${key}`,
    actions: back ? [{ label: tx`Back to ${back}`, run: () => void switchBack() }] : [],
  });
}

/** Returns to the item this window was in before its last switch. */
export async function switchBack(): Promise<void> {
  const previous = useWorkItemUi.getState().previous;
  if (!previous) return;
  const items = workItemsNow();
  const item = items.find((i) => i.id === previous.id) ?? itemOfTask(items, previous.task);
  if (!item) return;
  const task = item.tasks.find((t) => t.id === previous.task);
  await switchToWorkItem(item, "workspace", task);
}
