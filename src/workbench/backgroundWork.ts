import { useEffect, useState } from "react";
import { call, commands, isTauri, onIdeEvent, type BackgroundCheckout, type RunOwner } from "@/platform/ipc";
import { samePath } from "@/platform/project";
import { isRemoteWindow } from "@/platform/remote";
import { useWorkPlaces } from "./contributions";

/** A run of a checkout as the host lists it. */
export interface BackgroundRun {
  name: string;
  port: number | null;
  startedMs: number | null;
  owner: RunOwner | null;
}

export interface BackgroundWork extends BackgroundCheckout {
  /** Where, since when and by whom its runs were started; empty without a factory or on an older host. */
  running: readonly BackgroundRun[];
}

/** The checkouts with what the host knows of their runs, which only a factory shows. */
async function withRuns(work: readonly BackgroundCheckout[]): Promise<readonly BackgroundWork[]> {
  const wanted = useWorkPlaces.getState().factory && work.some((c) => c.runs.length > 0);
  const listed = wanted ? await call(commands.runPlaceList()).catch(() => null) : null;
  const runs = Array.isArray(listed) ? listed.filter((r) => r.running) : [];
  return work.map((c) => ({
    ...c,
    running: runs
      .filter((r) => r.root && samePath(r.root, c.root))
      .map((r) => ({
        name: r.name,
        port: r.port ?? null,
        startedMs: r.startedMs ?? null,
        owner: r.owner ?? null,
      })),
  }));
}

/** Whether `c` has work a close would end: a run, a debug session, a busy terminal, unsaved edits. */
export const isBusy = (c: BackgroundCheckout) =>
  c.runs.length > 0 || c.debugSessions.length > 0 || c.busyTerminals > 0 || c.unsaved > 0;

/**
 * The checkouts this window keeps working in the background, refreshed when it moves to
 * another checkout, when something happens in one, and when the window gets the focus.
 */
export function useBackgroundWork(root: string | undefined): readonly BackgroundWork[] {
  const [state, setState] = useState<{ root: string; work: readonly BackgroundWork[] } | null>(null);
  useEffect(() => {
    if (!root || !isTauri() || isRemoteWindow()) return;
    let live = true;
    const refresh = () =>
      void call(commands.projectBackgroundWork())
        .then(withRuns)
        .then((work) => live && setState({ root, work }))
        .catch(() => {});
    refresh();
    const offs = [
      onIdeEvent("checkoutActivity", refresh),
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

const NONE: readonly BackgroundWork[] = [];
