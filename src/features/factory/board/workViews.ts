/** The views of the Work tab: the board itself, and the ones other parts of the factory add to it. */
import type { ReactNode } from "react";
import { create } from "zustand";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { maybeEditorService, useBrowserPages, type EditorInput } from "@/workbench/contributions";
import { DESIGN_KIND } from "../design/kind";
import { useFactory } from "../store";
import { BOARD, openTab } from "./tabs";
import { keepPage, setView, useBoardView, viewOf } from "./view";

export type WorkView = "board" | "standup" | "design" | "browser" | "health" | "azure";

const TITLES: readonly [WorkView, string][] = [
  ["board", "Board"],
  ["standup", "Standup"],
  ["design", "Design"],
  ["browser", "Browser"],
  // Its id is what is kept and asked for since it was Health alone.
  ["health", "Factory"],
  ["azure", "Azure"],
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
  /** It has nothing of its own to show: it is its page, which this opens. */
  page?: () => Promise<unknown>;
  render: () => ReactNode;
}

const useEntries = create<{ entries: readonly WorkViewEntry[] }>(() => ({ entries: [] }));

/** Adds a view to the Work tab; it stands in the tab's own order. */
export function registerWorkView(entry: WorkViewEntry): () => void {
  useEntries.setState((s) => ({ entries: [...s.entries.filter((e) => e.id !== entry.id), entry] }));
  return () => useEntries.setState((s) => ({ entries: s.entries.filter((e) => e !== entry) }));
}

export const useWorkEntries = (): readonly WorkViewEntry[] => useEntries((s) => s.entries);

/** A page that belongs to a view and stands in its place: the view stays marked over it. */
interface PageOfView {
  view: WorkView;
  /** What leads from the page to the view itself, in More Pages; without it the page is all there is. */
  itself?: string;
  /** There is still something on it to go back to. */
  there?: () => boolean;
}

const PAGES: Readonly<Record<string, PageOfView>> = {
  [DESIGN_KIND]: { view: "design" },
  // The person's own Browser tabs; the view itself is the product as it runs.
  browser: {
    view: "browser",
    itself: "Watch the Product Run",
    there: () => !!useBrowserPages.getState().service?.count(),
  },
};

export const pageOfView = (page: EditorInput | undefined): PageOfView | undefined => page && PAGES[page.kind];

/** The page `view` was left on, when the view itself is not what the person saw there last. */
export function leftPage(project: string, view: WorkView): EditorInput | undefined {
  const page = viewOf(project).pages[view];
  return page && pageOfView(page)?.there?.() !== false ? page : undefined;
}

/** Goes to `view` as the person left it: on the page that was open there, or with the view itself as it was. */
export async function returnToView(view: WorkView): Promise<void> {
  const page = leftPage(useFactory.getState().factory?.projectId ?? "", view);
  if (page) await maybeEditorService()?.openInput(page, { focus: true });
  else await openWorkView(view, "left");
}

/** Opens the Work tab on `view` itself; `left`: as it was left, not on what its name says. */
export async function openWorkView(view: WorkView, how: "named" | "left" = "named"): Promise<void> {
  const entry = useEntries.getState().entries.find((e) => e.id === view);
  if (entry?.page) return void (await entry.page());
  if (how === "named") entry?.named?.();
  const project = useFactory.getState().factory?.projectId;
  if (project) {
    keepPage(project, view, null);
    setView(project, { view, resume: false, ...(how === "named" && { adding: false }) });
  }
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
