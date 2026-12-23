import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { lazyComponent } from "@/ui";
import { editorService, registerAgentSide, registerEditorKind } from "@/workbench/contributions";
import { openWorkView, registerWorkView } from "../board/workViews";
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
import { showWorkPage, type WorkStep } from "./work";

const DesignEditor = lazyComponent(() => import("./DesignEditor").then((m) => m.DesignEditor));
const WorkDesign = lazyComponent(() => import("./WorkDesign").then((m) => m.WorkDesign));
const CommentsPanel = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsPanel));
const CommentsActions = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsActions));

/** What to show in the tab: a page, an entry on its canvas, or a comment. */
interface OpenDesignArg {
  page?: string;
  entry?: string;
  comment?: string;
}

/** A design in the Work tab: how far it is, or an earlier step of it. */
interface OpenWorkArg {
  page?: string;
  step?: WorkStep;
}

/** Says on the tab that options wait for the person. */
function waiting(factory: FactorySnapshot): string | null {
  const count = factory.designsWaiting ?? 0;
  if (count === 0) return null;
  return count === 1 ? tx("One design waits for your choice") : tx`${count} designs wait for your choice`;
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
    registerWorkView({ id: "design", dot: waiting, render: () => createElement(WorkDesign) }),
    registerAgentSide({
      id: COMMENTS_SIDE,
      get title() {
        return t("factory.comments");
      },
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
        id: "factory.design.decide",
        title: "Choose Designs",
        category: "Software Factory",
        icon: "toolwindow-documentation",
        when: hasFactory,
        keywords: ["options", "built", "compare"],
        run: async ({ arg }) => {
          const { page, step } = (arg ?? {}) as OpenWorkArg;
          if (page) showWorkPage(page, step);
          await openWorkView("design");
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
  const off = useProject.subscribe((s, before) => {
    if (!s.project) useDesign.setState({ book: undefined });
    if (s.project?.root !== before.project?.root) showWorkPage(null);
  });
  return () => {
    off();
    disposers.reverse().forEach((d) => d());
  };
}
