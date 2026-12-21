/**
 * The places of the title bar's session control: the sessions you were in last, each in a place it
 * keeps. The one the window shows is open in its own place, so pressing another only moves which
 * place is open. A session with a question for you takes the place of the one touched longest ago.
 */
import { create } from "zustand";
import type { AgentTask } from "@/bindings";

/** How many sessions the title bar shows, the open one included. */
export const PLACE_COUNT = 4;

export interface PlacesInput {
  tasks: Iterable<AgentTask>;
  /** The session this window shows; always has a place. */
  current: string | null;
  /** The places as they were last shown. */
  order: readonly string[];
  /** Whether a session waits on the user (a question, a permission, a commit…). */
  asking: (task: AgentTask) => boolean;
}

const recent = (a: AgentTask, b: AgentTask) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0);

/** The session ids by place, first to last. */
export function placesOf({ tasks, current, order, asking }: PlacesInput): string[] {
  const eligible = new Map<string, AgentTask>();
  for (const task of tasks) if (task.id === current || task.status !== "archived") eligible.set(task.id, task);
  const newest = [...eligible.values()].sort(recent);
  const places = order.filter((id, i) => eligible.has(id) && order.indexOf(id) === i).slice(0, PLACE_COUNT);
  const asks = (id: string) => asking(eligible.get(id)!);
  /** Gives `id` a free place, else that of the session touched longest ago that can go. */
  const seat = (id: string) => {
    if (places.includes(id)) return;
    if (places.length < PLACE_COUNT) return void places.push(id);
    const out = newest.findLast((t) => places.includes(t.id) && t.id !== current && !asks(t.id));
    if (out) places[places.indexOf(out.id)] = id;
  };
  if (current && eligible.has(current)) seat(current);
  for (const task of newest) if (asks(task.id)) seat(task.id);
  for (const task of newest) if (places.length < PLACE_COUNT) seat(task.id);
  return places;
}

interface SlotsState {
  /** The places on screen: what the next render starts from, and what the actions switch to. */
  shown: string[];
}

export const useSessionSlots = create<SlotsState>(() => ({ shown: [] }));

/** The action that switches to the session in place `n` (1-based). */
export const slotAction = (n: number) => `agents.switchToRecentSession${n}`;
