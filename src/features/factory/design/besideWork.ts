/**
 * Before a factory was started, and after it was turned off, the design book stands beside Work by itself, until the
 * person closes it in this project. With a factory it is a view of the Work tab.
 */
import { projectIdentity, useProject } from "@/platform/project";
import { maybeEditorService } from "@/workbench/contributions";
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

const isDue = (project: string) =>
  projectKey() === project && hasWork() && isOpen(BOARD) && !isOpen(DESIGN_KIND) && closedIn()[project] !== true;

/** Opens the tab after Work, once for each project this window shows, when the project has a book. */
export function keepBesideWork(): () => void {
  const looked = new Set<string>();
  const put = async (project: string) => {
    if (!useDesign.getState().book) await loadBook();
    if (!isDue(project)) return void looked.delete(project);
    const { book } = useDesign.getState();
    if (!book || !(book.pages.length || book.entries.length)) return;
    const afterWork = { background: true, focus: false, pinned: true, index: 1 };
    await maybeEditorService()?.openInput(tabInput(DESIGN_KIND), afterWork);
  };
  const check = () => {
    const project = projectKey();
    if (!project) return;
    if (useFactory.getState().factory) {
      // From now on Work shows the book itself.
      looked.delete(project);
      if (isOpen(BOARD) && isOpen(DESIGN_KIND)) void maybeEditorService()?.closeInput?.(DESIGN_KIND);
      return;
    }
    if (isOpen(DESIGN_KIND)) {
      looked.add(project);
      setClosed(project, false);
    } else if (!looked.has(project) && isDue(project)) {
      looked.add(project);
      // A window that closes meanwhile refuses the tab and says so itself.
      put(project).catch(() => undefined);
    }
  };
  // The editor's service may come after this feature.
  let offTabs: (() => void) | undefined;
  const follow = () => {
    offTabs ??= maybeEditorService()?.onOpenTabsChange?.(check);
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
      if (s.setup?.id !== before.setup?.id) follow();
    }),
    onBegun(follow),
  ];
  return () => {
    offTabs?.();
    for (const stop of stops) stop();
  };
}
