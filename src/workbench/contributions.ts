/**
 * Workbench extension points. Features contribute UI here instead of the
 * workbench importing features, so feature folders stay independent:
 *
 *   registerToolWindow({ id: "project", title: "Project", icon: "folder",
 *                        anchor: "left", component: ProjectView });
 *
 * The workbench renders whatever is registered; the action
 * `toolwindow.<id>` toggles it (registered automatically).
 */
export * from "./contributions/registry";
export * from "./contributions/editor";
export * from "./contributions/shellServices";
export * from "./contributions/services";
export * from "./contributions/fileDecorations";
export * from "./contributions/settings";
export * from "./contributions/searchPlugins";
export * from "./contributions/menus";
export * from "./contributions/vcs";
export * from "./contributions/repositories";
export * from "./contributions/diffViewer";
export * from "./contributions/runDebug";
export * from "./contributions/coverage";
export * from "./contributions/tasks";
export * from "./contributions/ticketSite";
export * from "./contributions/browserActivity";
export * from "./contributions/browserPages";
export * from "./contributions/designCapture";
export * from "./contributions/stage";
export * from "./contributions/follow";
export * from "./contributions/place";
export * from "./contributions/projectFactories";
export * from "./contributions/newProject";
export * from "./contributions/workPlaces";
export * from "./contributions/talk";
export * from "./contributions/agents";
export * from "./contributions/sessionNow";
export * from "./contributions/bookmarks";

type NoticeWords = (text: string) => string;
let words: NoticeWords | null = null;

/** Says the backend's own sentences in the person's language, several in one text too; any other text as it is. */
export function provideNoticeWords(say: NoticeWords): () => void {
  words = say;
  return () => {
    if (words === say) words = null;
  };
}

/** `text` of a backend notice in the words a feature provided; as it is when none knows it. */
export const noticeWords: NoticeWords = (text) => words?.(text) ?? text;
