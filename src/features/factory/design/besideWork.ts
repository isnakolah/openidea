/**
 * Before a factory was started, and after it was turned off, the design book stands beside Work by itself, until the
 * person closes it in this project. With a factory it is a view of the Work tab.
 */
import { logWarning } from "@/platform/errorLog";
import { projectIdentity, useProject } from "@/platform/project";
import { maybeEditorService, placeOf } from "@/workbench/contributions";
import { useKept } from "../board/kept";
import { BOARD, tabInput } from "../board/tabs";
import { isSettingUp, onBegun } from "../setup/page/begun";
import { useSetup } from "../setup/store";
import { useFactory } from "../store";
import { DESIGN_KIND } from "./kind";
import { loadBook, useDesign } from "./state";

const CLOSED_KEY = "openidea.factory.designClosed";

const projectKey = () => projectIdentity(useProject.getState().project);

function closedIn(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "{}");
    return typeof kept === "object" && kept !== null ? { ...kept } : {};
  } catch {
    return {};
  }
}

function setClosed(project: string, closed: boolean) {
  const { [project]: was, ...others } = closedIn();
  if ((was === true) === closed) return;
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify(closed ? { ...others, [project]: true } : others));
  } catch {
    // Without storage it lasts as long as the window.
  }
}

/** The person closed the tab: it stays away here until they open it again. */
export function bookClosed(): void {
  const project = projectKey();
  if (project && useFactory.getState().factory === null) setClosed(project, true);
}

/** Work is there to stay without a factory: for one that was turned off, or for one on its way. */
const hasWork = () => useFactory.getState().factory === null && (isSettingUp() || useKept.getState().kept);

const isOpen = (key: string) =>
  maybeEditorService()
    ?.openTabs?.()
    .some((t) => t.input.key === key) ?? false;

/** Work's tab is there, also while Plan, Team or another page stands in it. */
const isWorkOpen = () => {
  const work = placeOf(tabInput(BOARD));
  const tabs = maybeEditorService()?.openTabs?.() ?? [];
  return tabs.some(({ input }) => input.key === BOARD || (!!work && placeOf(input) === work));
};

const isDue = (project: string) =>
  projectKey() === project && hasWork() && isWorkOpen() && !isOpen(DESIGN_KIND) && closedIn()[project] !== true;

/** Opens the tab after Work, once for each project this window shows, when the project has a book. */
export function keepBesideWork(): () => void {
  const looked = new Set<string>();
  /** Nothing came of it there; tried again when something is different, not at every tab. */
  const waiting = new Set<string>();
  const mended = new Set<string>();
  let said = "";
  const failed = (project: string, e: unknown) => {
    looked.delete(project);
    waiting.add(project);
    const root = useProject.getState().project?.root;
    const [why = ""] = (e instanceof Error ? e.message : String(e)).split("\n");
    const line = `design: the book was not opened beside Work: ${root ? why.replaceAll(root, "…") : why}`;
    if (line !== said) logWarning(line);
    said = line;
  };
  const put = async (project: string) => {
    if (!useDesign.getState().book) await loadBook();
    if (!isDue(project)) return void looked.delete(project);
    const { book, error } = useDesign.getState();
    if (!book && error !== null) return failed(project, error);
    if (!book || !(book.pages.length || book.entries.length)) {
      looked.delete(project);
      waiting.add(project);
      return;
    }
    const afterWork = { background: true, focus: false, pinned: true, index: 1 };
    await maybeEditorService()?.openInput(tabInput(DESIGN_KIND), afterWork);
  };
  const check = () => {
    const project = projectKey();
    if (!project) return;
    if (useFactory.getState().factory) {
      // From now on Work shows the book itself.
      looked.delete(project);
      if (isWorkOpen() && isOpen(DESIGN_KIND)) void maybeEditorService()?.closeInput?.(DESIGN_KIND);
      return;
    }
    if (isOpen(DESIGN_KIND)) {
      looked.add(project);
      setClosed(project, false);
      // The book was in front in the tab they shared, and came back without Work.
      if (hasWork() && !mended.has(project)) {
        mended.add(project);
        const beforeIt = { background: true, focus: false, pinned: true, index: 0 };
        if (!isWorkOpen())
          maybeEditorService()
            ?.openInput(tabInput(BOARD), beforeIt)
            .catch((e: unknown) => {
              mended.delete(project);
              failed(project, e);
            });
      }
    } else if (!looked.has(project) && !waiting.has(project) && isDue(project)) {
      looked.add(project);
      put(project).catch((e: unknown) => failed(project, e));
    }
  };
  // The editor's service may come after this feature.
  let offTabs: (() => void) | undefined;
  const follow = () => {
    offTabs ??= maybeEditorService()?.onOpenTabsChange?.(check);
    waiting.clear();
    check();
  };
  follow();
  const stops = [
    useFactory.subscribe((s, before) => {
      if (s.factory?.projectId !== before.factory?.projectId || (s.factory === null) !== (before.factory === null))
        follow();
    }),
    useKept.subscribe(follow),
    useSetup.subscribe((s, before) => {
      const [now, was] = [s.setup, before.setup];
      if (now?.id !== was?.id || now?.reading !== was?.reading || now?.stopped !== was?.stopped) follow();
    }),
    onBegun(follow),
  ];
  window.addEventListener("focus", follow);
  return () => {
    window.removeEventListener("focus", follow);
    offTabs?.();
    for (const stop of stops) stop();
  };
}
