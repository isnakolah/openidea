/**
 * What the user works in while the agent leads: a file they typed in, a browser tab they took,
 * a run they answered. The agent works around it until the user gives it back.
 */
import { create } from "zustand";

export interface YoursItem {
  /** Stable for the thing: `file:<path>`, `browser:<tab>`… */
  id: string;
  /** Its short name ("TodoHandler.cs"). */
  label: string;
  /** The agent task it was taken from; null when the feature doesn't know. */
  task: string | null;
  giveBack: () => void;
}

/** Newest last. */
export const useYours = create<{ items: readonly YoursItem[] }>(() => ({ items: [] }));

export function claimYours(item: YoursItem) {
  useYours.setState((s) => ({ items: [...s.items.filter((i) => i.id !== item.id), item] }));
}

/** `id` is the agent's to work in again (or gone). */
export function releaseYours(id: string) {
  if (useYours.getState().items.some((i) => i.id === id))
    useYours.setState((s) => ({ items: s.items.filter((i) => i.id !== id) }));
}
