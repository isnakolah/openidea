/** The task the live band under the board shows, picked by its Azure chip. */
import { create } from "zustand";

interface Band {
  project: string | null;
  task: number | null;
}

const useBand = create<Band>(() => ({ project: null, task: null }));

/** Shows `task` in the band, or closes the band when it shows it already. */
export function toggleBand(project: string, task: number): void {
  const s = useBand.getState();
  useBand.setState(s.project === project && s.task === task ? { task: null } : { project, task });
}

export const closeBand = (): void => useBand.setState({ task: null });

/** The task the band shows on `project`'s board; `null` while it is closed. */
export const useBandTask = (project: string | null | undefined): number | null =>
  useBand((s) => (project && s.project === project ? s.task : null));
