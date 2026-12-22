/** The views of the Work tab: the board itself, and the ones other parts of the factory add to it. */
import type { ReactNode } from "react";
import { create } from "zustand";
import type { FactorySnapshot } from "@/platform/ipc";
import { useFactory } from "../store";
import { BOARD, openTab } from "./tabs";
import { setView, useBoardView } from "./view";

export type WorkView = "board" | "standup" | "design" | "browser" | "health";

export interface WorkViewEntry {
  id: Exclude<WorkView, "board">;
  /** A dot on the view's tab, with its tooltip, or null. */
  dot?: (factory: FactorySnapshot) => string | null;
  /** Blue instead of amber: something to read, nothing that waits. */
  tone?: "warning" | "info";
  render: () => ReactNode;
}

const useEntries = create<{ entries: readonly WorkViewEntry[] }>(() => ({ entries: [] }));

/** Adds a view to the Work tab; it stands in the tab's own order. */
export function registerWorkView(entry: WorkViewEntry): () => void {
  useEntries.setState((s) => ({ entries: [...s.entries.filter((e) => e.id !== entry.id), entry] }));
  return () => useEntries.setState((s) => ({ entries: s.entries.filter((e) => e !== entry) }));
}

export const useWorkEntries = (): readonly WorkViewEntry[] => useEntries((s) => s.entries);

/** Opens the Work tab on `view`. */
export async function openWorkView(view: WorkView): Promise<void> {
  const project = useFactory.getState().factory?.projectId;
  if (project) setView(project, { view, resume: false, adding: false });
  await openTab(BOARD);
}

/** The view the Work tab shows; one that is not there leaves the board. */
export function useWorkView(): WorkView {
  const project = useFactory((s) => s.factory?.projectId ?? "");
  const { view } = useBoardView(project);
  const there = useEntries((s) => view === "board" || s.entries.some((e) => e.id === view));
  return there ? view : "board";
}
