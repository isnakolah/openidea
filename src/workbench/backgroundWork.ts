import { useEffect, useState } from "react";
import { call, commands, isTauri, onIdeEvent, type BackgroundCheckout } from "@/platform/ipc";
import { isRemoteWindow } from "@/platform/remote";
import { useWorkPlaces } from "./contributions";

/** Whether `c` has work a close would end: a run, a debug session, a busy terminal, unsaved edits. */
export const isBusy = (c: BackgroundCheckout) =>
  c.runs.length > 0 || c.debugSessions.length > 0 || c.busyTerminals > 0 || c.unsaved > 0;

/**
 * The checkouts this window keeps working in the background, refreshed when it moves to
 * another checkout, when something happens in one, and when the window gets the focus.
 */
export function useBackgroundWork(root: string | undefined): readonly BackgroundCheckout[] {
  const [state, setState] = useState<{ root: string; work: readonly BackgroundCheckout[] } | null>(null);
  useEffect(() => {
    if (!root || !isTauri() || isRemoteWindow()) return;
    let live = true;
    const refresh = () =>
      void call(commands.projectBackgroundWork())
        .then((work) => live && setState({ root, work }))
        .catch(() => {});
    refresh();
    const offs = [
      onIdeEvent("checkoutActivity", refresh),
      // What an agent starts in a worktree is no activity of a checkout.
      onIdeEvent("runsChanged", () => {
        if (useWorkPlaces.getState().factory) refresh();
      }),
    ];
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      offs.forEach((off) => off());
      window.removeEventListener("focus", refresh);
    };
  }, [root]);
  return (state && state.root === root ? state.work : null) ?? NONE;
}

const NONE: readonly BackgroundCheckout[] = [];
