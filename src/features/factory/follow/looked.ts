/** Which step the look shows: the newest, or the one the person turned to with the keys from anywhere. */
import { create } from "zustand";
import { setLook, showStep, turn, useFollow } from "./store";

export const useLook = create<{ turned: boolean }>(() => ({ turned: false }));

/** Follows the newest step again. */
export const resetLook = (): void => useLook.setState({ turned: false });

export function toggleLook(): void {
  resetLook();
  setLook(!useFollow.getState().look);
}

/** A step back or on from outside the tab: the look shows it. The first press goes from what the look showed. */
export function turnLook(by: 1 | -1): void {
  const { look, steps } = useFollow.getState();
  if (!steps.length) return;
  const wasAtNewest = look && !useLook.getState().turned;
  useLook.setState({ turned: true });
  if (!look) setLook(true);
  if (!wasAtNewest) return turn(by);
  const before = steps.at(-2);
  if (by === -1 && before) showStep(before.id);
}
