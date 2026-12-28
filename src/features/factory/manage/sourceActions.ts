/** Leaving a tracker out of a factory that runs, and taking it back. */
import type { Action } from "@/platform/actions";
import { factoryClient } from "../client";
import { trackerOf } from "../shared/trackers";
import { refreshFactory, useFactory } from "../store";

export const LEAVE_OUT = "factory.source.leaveOut";
export const BRING_BACK = "factory.source.bringBack";

const action = (id: string, title: string, run: (source: string) => Promise<void>): Action => ({
  id,
  title,
  category: "Software Factory",
  // It needs `{ source }`: the id of a tracker.
  hidden: true,
  when: "projectOpen",
  enabled: ({ arg }) => !!useFactory.getState().factory && trackerOf(arg) !== null,
  run: ({ arg }) => run(trackerOf(arg)!),
});

export const sourceActions: Action[] = [
  action(LEAVE_OUT, "Leave a Tracker Out of the Factory", async (source) => {
    await factoryClient().leaveOutSource(source, true);
    await refreshFactory();
  }),
  action(BRING_BACK, "Read a Tracker That Was Left Out Again", async (source) => {
    await factoryClient().leaveOutSource(source, false);
    await refreshFactory();
    await factoryClient().refreshSources(source);
    await refreshFactory();
  }),
];
