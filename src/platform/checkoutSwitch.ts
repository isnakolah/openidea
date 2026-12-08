/**
 * A switch of this window to another checkout of its project (an agent's worktree, or back to
 * the main one), while it is under way. The window stays: what it shows now stays on screen,
 * dimmed, until the other checkout's tabs return, and the status bar shows the progress.
 */
import { create } from "zustand";

interface CheckoutSwitchState {
  /** What the window is switching to (a branch or folder name); null when no switch runs. */
  target: string | null;
}

export const useCheckoutSwitch = create<CheckoutSwitchState>(() => ({ target: null }));

let generation = 0;

/** Starts a switch to `target`; the returned function ends it (only the latest switch's ends it). */
export function beginCheckoutSwitch(target: string): () => void {
  const mine = ++generation;
  useCheckoutSwitch.setState({ target });
  return () => {
    if (mine === generation) useCheckoutSwitch.setState({ target: null });
  };
}
