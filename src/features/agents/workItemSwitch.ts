/**
 * Switching the window between work items (IntelliJ's Open Task, driven by agent work): the
 * window moves to the item's place on disk, its worktree or the checkout on its branch, and
 * the Agent panel shows the item's session. Opening only the chat, or the item in a new
 * window, are the other two ways.
 */
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import { notifications } from "@/workbench/contributions";
import { ask } from "@/workbench/messages";
import {
  checkoutsHaveWindows,
  isOpenHere,
  switchCheckout,
  type CheckoutArrival,
  type CheckoutShown,
} from "@/workbench/switchCheckout";
import { ARRIVE_ACTION, type SessionArrival } from "./sessionArrival";
import { openTask, useAgents, whenTaskLoaded } from "./store";
import { setPreviousItem, useWorkItemUi, workItemsNow } from "./workItemState";
import { currentWorkItem, itemOfTask, leadTask, type WorkItem } from "./workItems";

/** `workspace` moves the window into the item; `chat` only shows its session; `window` opens it in a new window. */
export type SwitchMode = "workspace" | "chat" | "window";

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

/**
 * The one place that shows the checkout `place` for session `session`. Each checkout has a window
 * of its own in the frame: the frame swaps to it with the session open there (`arrival` says
 * what else that window is told), and this window stays as it is behind, its chat and its work
 * going on. Where checkouts share one window (a remote project), the window moves in place: the
 * chat moves at once and the status bar shows the progress (`label`). False when the checkout
 * is not shown: the window stays where it was.
 */
export async function moveWindowTo(
  session: Pick<AgentTask, "id">,
  place: string,
  label = basename(place),
  arrival: Omit<SessionArrival, "task"> = {},
): Promise<CheckoutShown> {
  if (isOpenHere(place)) return "here";
  if (checkoutsHaveWindows()) {
    const then: CheckoutArrival = { action: ARRIVE_ACTION, arg: { ...arrival, task: session.id } };
    return switchCheckout(place, label, undefined, then);
  }
  const s = useAgents.getState();
  const previousChat = s.sessionLocation === "toolWindow" ? s.docked : null;
  if (s.sessionLocation === "toolWindow") openTask(session.id, { focus: false });
  const switched = await switchCheckout(place, label, () => whenTaskLoaded(session.id));
  if (!switched && previousChat && previousChat !== session.id) openTask(previousChat, { focus: false });
  return switched;
}

const itemLabel = (item: Pick<WorkItem, "key" | "title">) => item.key || item.title;

/** Moves this window into `item` (or `mode` says otherwise) and shows `task`, else the item's lead session. */
export async function switchToWorkItem(item: WorkItem, mode: SwitchMode = "workspace", task?: AgentTask) {
  const session = task ?? leadTask(item);
  if (!session) return;
  if (mode === "chat") {
    // Open Chat Only: the one way a chat is shown away from its checkout, when asked for by name.
    openTask(session.id, { here: true });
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
    const lead = current ? leadTask(current) : undefined;
    const previous =
      current && lead && current.id !== item.id ? { id: current.id, key: current.key, task: lead.id } : null;
    const shown = await moveWindowTo(session, place, session.branch ?? item.branch ?? basename(place), { previous });
    // The session's own window has it now, as quietly as a tab: this one keeps what it showed.
    if (shown !== "here") return;
    moved.push(place);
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
