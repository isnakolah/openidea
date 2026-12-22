import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { lazyComponent } from "@/ui";
import { editorService, registerAgentSide, registerEditorKind } from "@/workbench/contributions";
import { useFactory } from "../store";
import { COMMENTS_SIDE, DESIGN_KIND, toggleComments } from "./kind";
import { commentsOn, isOpen } from "./model";
import {
  loadBook,
  openComment,
  openOnCanvas,
  openPage,
  pageOf,
  setNarrow,
  startDesign,
  useDesign,
  useSideList,
  wantBook,
} from "./state";

const DesignEditor = lazyComponent(() => import("./DesignEditor").then((m) => m.DesignEditor));
const CommentsPanel = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsPanel));
const CommentsActions = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsActions));

/** What to show in the tab: a page, an entry on its canvas, or a comment. */
interface OpenDesignArg {
  page?: string;
  entry?: string;
  comment?: string;
}

const canvas = async (run: (c: import("./Canvas").CanvasControls) => void) => {
  const controls = (await import("./Canvas")).canvasControls();
  if (controls) run(controls);
};

export function activateDesign(): () => void {
  const hasFactory = "projectOpen";
  const disposers = [
    startDesign(),
    registerEditorKind({
      kind: DESIGN_KIND,
      component: () => createElement(DesignEditor),
      title: () => "Design",
      icon: () => "toolwindow-documentation",
      pinnedByDefault: true,
      restorable: true,
      keepAlive: true,
    }),
    registerAgentSide({
      id: COMMENTS_SIDE,
      title: "Comments",
      covers: (input) => input.kind === DESIGN_KIND,
      component: CommentsPanel,
      Tools: CommentsActions,
      useCount: () => useDesign((s) => (s.book ? commentsOn(s.book, pageOf(s)).filter(isOpen).length : 0)),
    }),
    registerActions([
      {
        id: "factory.design.open",
        title: "Design",
        category: "Software Factory",
        icon: "toolwindow-documentation",
        when: hasFactory,
        keywords: ["design book", "canvas", "screens", "colours"],
        run: async ({ arg }) => {
          const { page, entry, comment } = (arg ?? {}) as OpenDesignArg;
          await editorService().openInput({ kind: DESIGN_KIND, key: DESIGN_KIND }, { focus: true });
          if (comment || entry) wantBook();
          if (!useDesign.getState().book && (comment || entry)) await loadBook();
          if (comment) openComment(comment);
          else if (entry) openOnCanvas(entry);
          else if (page) openPage(page);
        },
      },
      {
        id: "factory.design.comments",
        title: "Design Comments",
        category: "Software Factory",
        icon: "toolwindow-comments",
        when: hasFactory,
        run: toggleComments,
      },
      {
        id: "factory.design.toggleList",
        title: "Design: Show Only Icons in the List",
        category: "Software Factory",
        when: hasFactory,
        toggled: () => useSideList.getState().narrow,
        run: () => setNarrow(!useSideList.getState().narrow),
      },
      {
        id: "factory.design.add",
        title: "Add Designs…",
        category: "Software Factory",
        when: hasFactory,
        enabled: () => useFactory.getState().factory != null,
        run: async () => (await import("./addFiles")).addFiles(),
      },
      {
        id: "factory.design.zoomIn",
        title: "Design: Zoom In",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        run: () => canvas((c) => c.zoomIn()),
      },
      {
        id: "factory.design.zoomOut",
        title: "Design: Zoom Out",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        run: () => canvas((c) => c.zoomOut()),
      },
      {
        id: "factory.design.actualSize",
        title: "Design: Actual Size",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        run: () => canvas((c) => c.actualSize()),
      },
      {
        id: "factory.design.fit",
        title: "Design: Fit Page",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        run: () => canvas((c) => c.fit()),
      },
    ]),
  ];
  // A project without the tab never reads a book.
  const off = useProject.subscribe((s) => !s.project && useDesign.setState({ book: undefined }));
  return () => {
    off();
    disposers.reverse().forEach((d) => d());
  };
}
