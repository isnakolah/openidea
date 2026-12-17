/**
 * The title bar's recent-session buttons: the sessions you were in last, beside the one this
 * window shows. The one you leave takes the place of the one you open, so pressing a button twice
 * brings you back; a session with a question for you always takes the first place.
 */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";

/** How many recent sessions the title bar shows beside the current one. */
export const SLOT_COUNT = 3;

export interface SlotInput {
  tasks: Iterable<AgentTask>;
  /** The session this window shows; never a slot. */
  current: string | null;
  /** The slots as they were last shown, which keep their places. */
  order: readonly string[];
  /** Whether a session waits on the user (a question, a permission, a commit…). */
  asking: (task: AgentTask) => boolean;
}

const recent = (a: AgentTask, b: AgentTask) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0);

/** The slots' session ids, first to last. */
export function slotsOf({ tasks, current, order, asking }: SlotInput): string[] {
  const eligible = new Map<string, AgentTask>();
  for (const task of tasks) if (task.id !== current && task.status !== "archived") eligible.set(task.id, task);
  const base = order.filter((id, i) => eligible.has(id) && order.indexOf(id) === i).slice(0, SLOT_COUNT);
  for (const task of [...eligible.values()].sort(recent)) {
    if (base.length >= SLOT_COUNT) break;
    if (!base.includes(task.id)) base.push(task.id);
  }
  const asks = (id: string) => asking(eligible.get(id)!);
  const waiting = [...eligible.values()]
    .sort(recent)
    .map((t) => t.id)
    .filter((id) => !base.includes(id) && asks(id));
  return [...base.filter(asks), ...waiting, ...base.filter((id) => !asks(id))].slice(0, SLOT_COUNT);
}

/** The slots after the window moved from session `from` to `to`: `from` takes `to`'s place. */
export function afterSwitch(shown: readonly string[], from: string | null, to: string | null): string[] {
  if (!from || from === to) return shown.filter((id) => id !== to);
  const at = to ? shown.indexOf(to) : -1;
  const rest = shown.filter((id) => id !== from);
  if (at >= 0) return rest.map((id) => (id === to ? from : id));
  return [from, ...rest.filter((id) => id !== to)].slice(0, SLOT_COUNT);
}

interface SlotsState {
  /** The order the next render starts from. */
  order: string[];
  /** The slots on screen, for the Switch to Recent Session N actions. */
  shown: string[];
}

export const useSessionSlots = create<SlotsState>(() => ({ order: [], shown: [] }));

/** The action that switches to slot `n` (1-based). */
export const slotAction = (n: number) => `agents.switchToRecentSession${n}`;
