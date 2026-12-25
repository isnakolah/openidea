/** To the Follow tab, and back to one's own work. Only what the person presses comes here. */
import { executeAction } from "@/platform/actions";
import { editorService, maybeEditorService, useWorkPlaces, type EditorInput } from "@/workbench/contributions";
import { useFactory } from "../store";
import { TASK_KIND, TICKET_KIND, type TaskTab, type TicketTab } from "../task/places";
import { taskOfTicket } from "../shared/ticketSummary";
import { FOLLOW_KIND, followInput, type Target } from "./kind";
import { hasParts, isFollowable } from "./rows";
import { follow, showMoment, showStep, stopFollowing, useFollow } from "./store";

const inFront = (): EditorInput | null => maybeEditorService()?.activeInput?.() ?? null;

export const isTabInFront = (): boolean => inFront()?.kind === FOLLOW_KIND;

/** The task of the open page, or of the worktree the open file is in. */
function taskInFront(): number | null {
  const { factory } = useFactory.getState();
  const input = inFront();
  if (!factory || !input) return null;
  if (input.kind === TASK_KIND) return (input.data as TaskTab | undefined)?.task ?? null;
  if (input.kind === TICKET_KIND) {
    const key = (input.data as TicketTab | undefined)?.key;
    return key ? (taskOfTicket(factory, key)?.id ?? null) : null;
  }
  const { tab, places } = useWorkPlaces.getState();
  return places.find((p) => p.id === tab)?.task ?? null;
}

/** The task in front when somebody can be followed on it, else everyone. */
export function whatIsInFront(): Target {
  const { factory } = useFactory.getState();
  const task = taskInFront();
  const card = factory?.cards.find((c) => c.id === task);
  return factory && card && (isFollowable(factory, card) || hasParts(card))
    ? { type: "task", task: card.id }
    : { type: "everyone" };
}

/** Brings the tab to the front, at the step the person left. */
export async function showFollow(): Promise<void> {
  const { target } = useFollow.getState();
  if (target) await editorService().openInput(followInput(target), { focus: true, refreshData: true });
}

/** Follows `target` in the tab, at a step or a moment of it when one is given. */
export async function openFollow(target: Target, at: { step?: number; atMs?: number } = {}): Promise<void> {
  follow(target);
  if (at.step !== undefined) showStep(at.step);
  else if (at.atMs !== undefined) showMoment(at.atMs);
  await showFollow();
}

/** To the tab the person was in before; what is followed stays under it as a line. */
export async function backToWork(): Promise<void> {
  const editor = maybeEditorService();
  const before = editor?.openTabs?.().find((t) => t.input.kind !== FOLLOW_KIND);
  if (editor && before) await editor.openInput(before.input, { focus: true });
  else await executeAction("factory.board.open");
}

export async function stopAndClose(): Promise<void> {
  if (isTabInFront()) await backToWork();
  stopFollowing();
  await maybeEditorService()?.closeInput?.(FOLLOW_KIND);
}
