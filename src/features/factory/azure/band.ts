/** The task the live band under the board shows, picked by its Azure chip, and what the band shows of it. */
import { create } from "zustand";

/** The band's sections: the map, the requests, what the change did, testing it, and its config. */
export type BandTab = "map" | "requests" | "changed" | "test" | "config";

interface Band {
  project: string | null;
  task: number | null;
  tab: BandTab;
  /** The environment picked in the band; `null` follows the change to the furthest it reached. */
  env: string | null;
}

const useBand = create<Band>(() => ({ project: null, task: null, tab: "map", env: null }));

/** Shows `task` in the band, or closes the band when it shows it already. */
export function toggleBand(project: string, task: number): void {
  const s = useBand.getState();
  useBand.setState(
    s.project === project && s.task === task ? { task: null } : { project, task, env: s.task === task ? s.env : null },
  );
}

export const closeBand = (): void => useBand.setState({ task: null });

/** The task the band shows on `project`'s board; `null` while it is closed. */
export const useBandTask = (project: string | null | undefined): number | null =>
  useBand((s) => (project && s.project === project ? s.task : null));

export const useBandTab = (): BandTab => useBand((s) => s.tab);
export const setBandTab = (tab: BandTab): void => useBand.setState({ tab });

export const useBandEnv = (): string | null => useBand((s) => s.env);
export const setBandEnv = (env: string | null): void => useBand.setState({ env });
