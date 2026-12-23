/** The views of the Work tab: the board itself, and the ones other parts of the factory add to it. */
import type { ReactNode } from "react";
import { create } from "zustand";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { useFactory } from "../store";
import { BOARD, openTab } from "./tabs";
import { setView, useBoardView, viewOf } from "./view";

export type WorkView = "board" | "standup" | "design" | "browser" | "health";

const TITLES: readonly [WorkView, string][] = [
  ["board", "Board"],
  ["standup", "Standup"],
  ["design", "Design"],
  ["browser", "Browser"],
  // Its id is what is kept and asked for since it was Health alone.
  ["health", "Factory"],
];

export const WORK_VIEWS: readonly WorkView[] = TITLES.map(([id]) => id);

/** The name of a view, translated. */
export const titleOfView = (view: WorkView): string =>
  view === "board" ? t("factory.board") : tx(TITLES.find(([id]) => id === view)![1]);

export interface WorkViewEntry {
  id: Exclude<WorkView, "board">;
  /** A dot on the view's tab, with its tooltip, or null. */
  dot?: (factory: FactorySnapshot) => string | null;
  /** Blue instead of amber: something to read, nothing that waits. */
  tone?: "warning" | "info";
  /** A number on the view's tab, shown above 0. */
  count?: (factory: FactorySnapshot) => number;
  /** The tab's tooltip; beside a number it is part of the tab's name too. */
  tip?: (factory: FactorySnapshot) => string;
  /** It was asked for by its name, not gone back to: it shows what that name says. */
  named?: () => void;
  render: () => ReactNode;
}

const useEntries = create<{ entries: readonly WorkViewEntry[] }>(() => ({ entries: [] }));

/** Adds a view to the Work tab; it stands in the tab's own order. */
export function registerWorkView(entry: WorkViewEntry): () => void {
  useEntries.setState((s) => ({ entries: [...s.entries.filter((e) => e.id !== entry.id), entry] }));
  return () => useEntries.setState((s) => ({ entries: s.entries.filter((e) => e !== entry) }));
}

export const useWorkEntries = (): readonly WorkViewEntry[] => useEntries((s) => s.entries);

/** Opens the Work tab on `view`; `left`: as it was left, not on what its name says. */
export async function openWorkView(view: WorkView, how: "named" | "left" = "named"): Promise<void> {
  if (how === "named")
    useEntries
      .getState()
      .entries.find((e) => e.id === view)
      ?.named?.();
  const project = useFactory.getState().factory?.projectId;
  if (project) setView(project, { view, resume: false, adding: false });
  await openTab(BOARD);
}

/** One that is not there leaves the board. */
const thereOf = (view: WorkView, entries: readonly WorkViewEntry[]): WorkView =>
  entries.some((e) => e.id === view) ? view : "board";

/** The view the Work tab shows. */
export function useWorkView(): WorkView {
  const project = useFactory((s) => s.factory?.projectId ?? "");
  const { view } = useBoardView(project);
  return useEntries((s) => thereOf(view, s.entries));
}

/** What the view the Work tab was left on is called, translated. */
export function workViewTitle(): string {
  const view = thereOf(viewOf(useFactory.getState().factory?.projectId ?? "").view, useEntries.getState().entries);
  return titleOfView(view);
}
